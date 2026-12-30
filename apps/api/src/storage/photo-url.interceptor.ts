import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { StorageService } from './storage.service';

/** Endereço público da API nesta requisição (atrás do proxy HTTPS; na Vercel a API fica em /api). */
export function apiBaseUrl(req: Request): string {
  return `${req.protocol}://${req.get('host')}${process.env.VERCEL === '1' ? '/api' : ''}`;
}

/**
 * Campos com um arquivo do armazenamento: fotos dos itens, assinaturas (colaborador e conferência), logo e o
 * endereço devolvido logo depois de um envio ("url"). Só endereços do próprio armazenamento são trocados.
 */
const PHOTO_KEYS = new Set(['photoUrl', 'signatureUrl', 'logoUrl', 'imageUrl', 'url']);
/** Listas de arquivos: fotos do item, fotos do relato de avaria, evidências e anexos ESG / censo. */
const PHOTO_LIST_KEYS = new Set(['photoUrls', 'reportPhotoUrls', 'evidenceUrls', 'attachmentUrls']);

/**
 * Nas respostas, todo campo "photoUrl" (e "signatureUrl") passa a apontar para a rota /fotos da API.
 * O banco continua guardando o endereço do armazenamento: fotos antigas voltam a aparecer sem migração.
 */
@Injectable()
export class PhotoUrlInterceptor implements NestInterceptor {
  constructor(private readonly storage: StorageService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const base = apiBaseUrl(context.switchToHttp().getRequest<Request>());
    return next.handle().pipe(map((data) => this.rewrite(data, base, 0)));
  }

  private rewrite(value: unknown, base: string, depth: number): unknown {
    if (depth > 12 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = this.rewrite(value[i], base, depth + 1);
      return value;
    }
    if (value instanceof Date || Buffer.isBuffer(value)) return value;
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const item = record[key];
      if (PHOTO_KEYS.has(key) && typeof item === 'string' && item) record[key] = this.storage.displayUrl(item, base);
      // O armazenamento é privado: sem esta troca o navegador abre o endereço dele e recebe "Authorization".
      else if (PHOTO_LIST_KEYS.has(key) && Array.isArray(item)) record[key] = item.map((u) => (typeof u === 'string' && u ? this.storage.displayUrl(u, base) : u));
      else if (item && typeof item === 'object') record[key] = this.rewrite(item, base, depth + 1);
    }
    return record;
  }
}
