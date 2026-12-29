import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { dirname, resolve, sep } from 'node:path';
import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { publicApiUrl, s3Config, storageDriver } from '../config/env';
import sharp from 'sharp';

/** Pastas (prefixos) que a API pode gravar e apagar. */
const ALLOWED_PREFIXES = ['employee-photos/', 'checklist-photos/'];
/** Caminho público das fotos na própria API: /fotos/<chave>. */
export const PHOTO_ROUTE = 'fotos';

/** Chaves que a API entrega: fotos de crachá e de inspeção (nomes UUID, sem subpastas inesperadas). */
const SERVABLE_KEY = /^((employee-photos\/|checklist-photos\/[A-Za-z0-9-]+\/)[0-9a-f-]{36}\.(jpg|png|webp)|esg-evidence\/[A-Za-z0-9-]+\/[0-9a-f-]{36}\.(jpg|png|webp|pdf))$/;

/**
 * Larguras das versões reduzidas (/fotos/<chave>?w=320): miniatura do portal e foto do PDF.
 * Só estas: ninguém consegue pedir tamanhos arbitrários e encher o armazenamento.
 */
export const PHOTO_WIDTHS = [320, 900] as const;
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number];

/** Chave da versão reduzida, ao lado da original: <uuid>.jpg -> <uuid>.w320.jpg (sai junto ao apagar a pasta). */
export function resizedKey(key: string, width: PhotoWidth): string {
  return key.replace(/\.(jpg|png|webp)$/, `.w${width}.jpg`);
}

export type StoredFile = { body: Readable; contentType: string; length?: number };

/** Limite das fotos. Abaixo dos 4,5 MB que a Vercel aceita no corpo de uma requisição. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

interface StorageDriver {
  readonly publicBaseUrl: string;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** Lê o arquivo; null se não existir. */
  get(key: string): Promise<StoredFile | null>;
  /** Apaga tudo o que começa com o prefixo (pasta). Devolve quantos arquivos saíram. */
  removePrefix(prefix: string): Promise<number>;
}

/** Desenvolvimento: grava em disco e a API serve os arquivos em /uploads. */
class LocalDriver implements StorageDriver {
  private readonly root = resolve(process.env.UPLOADS_DIRECTORY || 'uploads');
  readonly publicBaseUrl = `${publicApiUrl()}/uploads`;

  private pathFor(key: string) {
    const path = resolve(this.root, key);
    if (!path.startsWith(`${this.root}${sep}`)) throw new BadRequestException('Destino inválido.');
    return path;
  }

  async put(key: string, body: Buffer) {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, { flag: 'wx', mode: 0o640 });
  }

  async remove(key: string) {
    try {
      await unlink(this.pathFor(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  async get(key: string): Promise<StoredFile | null> {
    const path = this.pathFor(key);
    try {
      const info = await stat(path);
      return { body: createReadStream(path), contentType: contentTypeFor(key), length: info.size };
    } catch {
      return null;
    }
  }

  async removePrefix(prefix: string) {
    const dir = this.pathFor(prefix.replace(/\/+$/, ''));
    const count = await readdir(dir).then((files) => files.length).catch(() => 0);
    await rm(dir, { recursive: true, force: true });
    return count;
  }
}

/** Produção: qualquer armazenamento compatível com S3 (Cloudflare R2, AWS S3, Backblaze B2, MinIO). */
class S3Driver implements StorageDriver {
  private readonly config = s3Config();
  private readonly client = new S3Client({
    region: this.config.region,
    endpoint: this.config.endpoint,
    forcePathStyle: this.config.forcePathStyle,
    credentials: { accessKeyId: this.config.accessKeyId, secretAccessKey: this.config.secretAccessKey },
  });
  readonly publicBaseUrl = this.config.publicUrl;

  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        // Nomes são UUIDs e nunca mudam: o arquivo pode ficar em cache por muito tempo.
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  async get(key: string): Promise<StoredFile | null> {
    try {
      const object = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      if (!object.Body) return null;
      return { body: object.Body as Readable, contentType: object.ContentType || contentTypeFor(key), length: object.ContentLength };
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return null;
      throw error;
    }
  }

  async removePrefix(prefix: string) {
    let removed = 0;
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.config.bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (page.Contents ?? []).map((item) => item.Key).filter((key): key is string => !!key);
      if (keys.length) {
        await this.client.send(new DeleteObjectsCommand({ Bucket: this.config.bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
        removed += keys.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return removed;
  }
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: StorageDriver = storageDriver() === 's3' ? new S3Driver() : new LocalDriver();

  /** Foto de funcionário (crachá). */
  async uploadFile(fileBuffer: Buffer, _fileName: string, mimetype: string): Promise<string> {
    return this.storeImage(fileBuffer, mimetype, 'employee-photos');
  }

  /** Evidência fotográfica de checklist, separada por empresa. */
  async uploadChecklistPhoto(fileBuffer: Buffer, mimetype: string, tenantId: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(tenantId)) throw new BadRequestException('Empresa inválida.');
    return this.storeImage(fileBuffer, mimetype, `checklist-photos/${tenantId}`);
  }

  /** Evidência da materialidade ESG (ata, documento, foto): PDF ou imagem, separada por empresa. */
  async uploadEsgEvidence(fileBuffer: Buffer, mimetype: string, tenantId: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(tenantId)) throw new BadRequestException('Empresa inválida.');
    const isPdf = fileBuffer.length > 4 && fileBuffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!isPdf) return this.storeImage(fileBuffer, mimetype, `esg-evidence/${tenantId}`);
    if (fileBuffer.length > MAX_IMAGE_BYTES) throw new BadRequestException('O arquivo precisa ter até 4 MB.');
    if (mimetype !== 'application/pdf') throw new BadRequestException('Envie um PDF ou uma imagem JPEG, PNG ou WebP.');
    const key = `esg-evidence/${tenantId}/${randomUUID()}.pdf`;
    await this.driver.put(key, fileBuffer, 'application/pdf');
    return `${this.driver.publicBaseUrl}/${key}`;
  }

  /**
   * Foto do visor e assinatura do bafômetro: dado sensível. Devolve só a chave (nunca um endereço público) e fica fora
   * da rota aberta /fotos; quem entrega é a API, com login e permissão.
   */
  async uploadBreathPhoto(fileBuffer: Buffer, mimetype: string, tenantId: string): Promise<string> {
    if (!/^[A-Za-z0-9-]+$/.test(tenantId)) throw new BadRequestException('Empresa inválida.');
    const url = await this.storeImage(fileBuffer, mimetype, `breath-photos/${tenantId}`);
    return url.slice(this.driver.publicBaseUrl.length + 1);
  }

  isBreathPhotoKey(key: string, tenantId: string): boolean {
    const prefix = `breath-photos/${tenantId}/`;
    return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key.slice(prefix.length));
  }

  async getBreathPhoto(key: string, tenantId: string): Promise<StoredFile | null> {
    return this.isBreathPhotoKey(key, tenantId) ? this.driver.get(key) : null;
  }

  async deleteTenantBreathPhotos(tenantId: string): Promise<number> {
    if (!/^[A-Za-z0-9-]+$/.test(tenantId)) throw new BadRequestException('Empresa inválida.');
    return this.driver.removePrefix(`breath-photos/${tenantId}/`);
  }

  /** Exclusão definitiva da empresa: apaga a pasta inteira das fotos de inspeção dela. */
  async deleteTenantChecklistPhotos(tenantId: string): Promise<number> {
    if (!/^[A-Za-z0-9-]+$/.test(tenantId)) throw new BadRequestException('Empresa inválida.');
    return this.driver.removePrefix(`checklist-photos/${tenantId}/`);
  }

  /**
   * Teste do armazenamento (super admin): grava, lê e apaga um arquivo pequeno.
   * Mostra onde a configuração falha em vez de a foto quebrar em silêncio.
   */
  async selfTest(): Promise<{ ok: boolean; driver: string; steps: Array<{ step: string; ok: boolean; error?: string }> }> {
    const key = `checklist-photos/_teste/${randomUUID()}.jpg`;
    const body = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const steps: Array<{ step: string; ok: boolean; error?: string }> = [];
    const attempt = async (step: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
        steps.push({ step, ok: true });
        return true;
      } catch (error) {
        steps.push({ step, ok: false, error: (error as Error).message?.slice(0, 300) });
        return false;
      }
    };
    if (await attempt('gravar', () => this.driver.put(key, body, 'image/jpeg'))) {
      await attempt('ler', async () => {
        const file = await this.driver.get(key);
        if (!file) throw new Error('arquivo gravado não foi encontrado');
        for await (const _ of file.body) {
          // consome o conteúdo
        }
      });
      await attempt('apagar', () => this.driver.remove(key));
    }
    return { ok: steps.every((s) => s.ok), driver: storageDriver(), steps };
  }

  /** Lê uma foto para a rota /fotos (só chaves de foto válidas). */
  async getPhoto(key: string): Promise<StoredFile | null> {
    if (!SERVABLE_KEY.test(key)) return null;
    return this.driver.get(key);
  }

  /**
   * Versão reduzida da foto (miniatura do portal, foto do PDF): feita na primeira vez que alguém pede
   * e guardada ao lado da original; dali em diante é só leitura. Vale para fotos antigas, sem migração.
   * Uma foto de 1280 px (~200 KB) vira ~15 KB em 320 px.
   */
  async getResizedPhoto(key: string, width: PhotoWidth): Promise<StoredFile | null> {
    if (!SERVABLE_KEY.test(key) || !PHOTO_WIDTHS.includes(width)) return null;
    if (key.endsWith('.pdf')) return this.driver.get(key); // documento: sem miniatura
    const target = resizedKey(key, width);
    const cached = await this.driver.get(target);
    if (cached) return cached;
    const original = await this.driver.get(key);
    if (!original) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of original.body) chunks.push(chunk as Buffer);
    const resized = await sharp(Buffer.concat(chunks))
      .rotate()
      // PNG com transparência (foto de crachá) vira JPEG com fundo branco, não preto.
      .flatten({ background: '#ffffff' }) // respeita a orientação gravada pela câmera
      .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 70, mozjpeg: true })
      .toBuffer();
    // Guardar é só para as próximas vezes: se falhar, a foto reduzida sai do mesmo jeito.
    await this.driver.put(target, resized, 'image/jpeg').catch((error: Error) => this.logger.warn(`Miniatura não guardada (${target}): ${error.message}`));
    return { body: Readable.from(resized), contentType: 'image/jpeg', length: resized.length };
  }

  /**
   * Endereço que o portal usa para mostrar a foto: a própria API (/fotos/<chave>), lendo do armazenamento.
   * Funciona com o bucket privado e não depende do endereço público do armazenamento.
   */
  displayUrl(url: string, apiBase: string): string {
    const key = this.keyFromUrl(url);
    return key && SERVABLE_KEY.test(key) ? `${apiBase}/${PHOTO_ROUTE}/${key}` : url;
  }

  /** Forma guardada no banco: sempre o endereço do armazenamento (aceita também o endereço /fotos da API). */
  canonicalUrl(url: string): string {
    const key = this.keyFromUrl(url);
    return key ? `${this.driver.publicBaseUrl}/${key}` : url;
  }

  /** Só aceita fotos enviadas por esta API para a mesma empresa. */
  isChecklistPhotoUrl(url: string, tenantId: string): boolean {
    const key = this.keyFromUrl(url);
    if (!key) return false;
    const prefix = `checklist-photos/${tenantId}/`;
    return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key.slice(prefix.length));
  }

  async deleteFile(publicUrl: string): Promise<void> {
    const key = this.keyFromUrl(publicUrl);
    if (!key || !ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix))) return;
    await this.driver.remove(key);
    // Versões reduzidas, se existirem (a remoção de arquivo inexistente não dá erro).
    if (SERVABLE_KEY.test(key)) {
      await Promise.all(PHOTO_WIDTHS.map((width) => this.driver.remove(resizedKey(key, width)).catch(() => undefined)));
    }
  }

  /** Converte uma URL pública na chave do arquivo, ou null se não for deste armazenamento. */
  private keyFromUrl(url: string): string | null {
    let target: URL;
    let base: URL;
    try {
      target = new URL(url);
      base = new URL(`${this.driver.publicBaseUrl}/`);
    } catch {
      return null;
    }
    let key: string;
    if (target.origin === base.origin && target.pathname.startsWith(base.pathname)) {
      key = decodeURIComponent(target.pathname.slice(base.pathname.length));
    } else {
      // Outro endereço (rota /fotos da API ou endereço antigo do armazenamento): vale só se o caminho
      // terminar numa chave de foto (employee-photos/... ou checklist-photos/<empresa>/<uuid>.jpg).
      const match = decodeURIComponent(target.pathname).match(/(?:^|\/)((?:employee-photos|checklist-photos)\/.+)$/);
      if (!match || !SERVABLE_KEY.test(match[1])) return null;
      key = match[1];
    }
    if (!key || key.includes('..') || key.includes('\\') || key.startsWith('/')) return null;
    return key;
  }

  private async storeImage(fileBuffer: Buffer, mimetype: string, folder: string): Promise<string> {
    if (fileBuffer.length === 0 || fileBuffer.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException('A foto precisa ter entre 1 byte e 4 MB.');
    }
    const imageType = this.detectImageType(fileBuffer);
    if (!imageType || imageType.mime !== mimetype) {
      throw new BadRequestException('Envie uma imagem JPEG, PNG ou WebP válida.');
    }
    const key = `${folder}/${randomUUID()}${imageType.extension}`;
    await this.driver.put(key, fileBuffer, imageType.mime);
    this.logger.log(`Stored ${key}`);
    return `${this.driver.publicBaseUrl}/${key}`;
  }

  private detectImageType(buffer: Buffer): { mime: string; extension: string } | null {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { mime: 'image/jpeg', extension: '.jpg' };
    }
    if (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      return { mime: 'image/png', extension: '.png' };
    }
    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return { mime: 'image/webp', extension: '.webp' };
    }
    return null;
  }
}

function contentTypeFor(key: string): string {
  if (key.endsWith('.pdf')) return 'application/pdf';
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}
