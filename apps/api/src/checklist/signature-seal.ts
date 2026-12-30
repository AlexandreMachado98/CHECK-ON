import { createHash, createPrivateKey, createPublicKey, hkdfSync, randomInt, sign, verify, type KeyObject } from 'node:crypto';
import { jwtSecret } from '../config/env';

/**
 * Selo da plataforma nas assinaturas eletrônicas avançadas: Ed25519 sobre os dados da assinatura, em ordem fixa.
 * Quem alterar o registro no banco (nome, data, código do conteúdo...) quebra o selo, e a página de verificação mostra.
 *
 * Chave: SIGNATURE_SEAL_KEY (32 bytes em base64 ou hex). Sem ela, deriva do JWT_SECRET (HKDF), para funcionar sem
 * configuração nova; trocar o JWT_SECRET sem definir SIGNATURE_SEAL_KEY faz os selos antigos aparecerem como de outra chave.
 */
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** Declaração aceita por quem assina (vai no selo pela versão). */
export const SIGNATURE_STATEMENT_V1 = 'Declaro que conferi esta inspeção e concordo com o seu conteúdo. Assino eletronicamente com a senha da minha conta.';

interface SealKeys { privateKey: KeyObject; publicKey: KeyObject; keyId: string; publicKeyBase64: string }
let cached: SealKeys | null = null;

function seed(): Buffer {
  const raw = process.env.SIGNATURE_SEAL_KEY?.trim();
  if (raw) {
    // 64 hex ou base64 de 32 bytes: usa direto. Qualquer outro texto longo (ex.: gerado pelo Render): o SHA-256 dele.
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    const decoded = /^[A-Za-z0-9+/]{43}=?$/.test(raw) ? Buffer.from(raw, 'base64') : null;
    if (decoded?.length === 32) return decoded;
    if (raw.length < 32) throw new Error('SIGNATURE_SEAL_KEY precisa ter pelo menos 32 caracteres (ex.: openssl rand -hex 32).');
    return createHash('sha256').update(raw).digest();
  }
  return Buffer.from(hkdfSync('sha256', jwtSecret(), 'checkon-signature-seal', 'ed25519-v1', 32));
}

export function sealKeys(): SealKeys {
  if (cached) return cached;
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed()]), format: 'der', type: 'pkcs8' });
  const publicKey = createPublicKey(privateKey);
  const der = publicKey.export({ format: 'der', type: 'spki' });
  cached = { privateKey, publicKey, keyId: createHash('sha256').update(der).digest('hex').slice(0, 16), publicKeyBase64: der.toString('base64') };
  return cached;
}

/** Só para testes: esquece a chave carregada. */
export function resetSealKeys() {
  cached = null;
}

export interface SealPayload {
  code: string;
  tenantId: string;
  checklistId: string;
  userId: string;
  userName: string;
  role: string;
  email: string | null;
  contentHash: string;
  signedAt: Date;
  ip: string | null;
}

function canonical(p: SealPayload): Buffer {
  return Buffer.from(JSON.stringify(['checkon-assinatura-v1', SIGNATURE_STATEMENT_V1, p.code, p.tenantId, p.checklistId, p.userId, p.userName, p.role, p.email, p.contentHash, p.signedAt.toISOString(), p.ip]));
}

export function sealSignature(p: SealPayload): { seal: string; keyId: string } {
  const keys = sealKeys();
  return { seal: sign(null, canonical(p), keys.privateKey).toString('base64'), keyId: keys.keyId };
}

/** VALIDO: confere com a chave atual. CHAVE_ANTERIOR: selado com outra chave. INVALIDO: dados alterados depois. */
export function checkSeal(p: SealPayload, seal: string | null, keyId: string | null): 'VALIDO' | 'CHAVE_ANTERIOR' | 'INVALIDO' {
  if (!seal) return 'INVALIDO';
  const keys = sealKeys();
  if (keyId && keyId !== keys.keyId) return 'CHAVE_ANTERIOR';
  try {
    return verify(null, canonical(p), keys.publicKey, Buffer.from(seal, 'base64')) ? 'VALIDO' : 'INVALIDO';
  } catch {
    return 'INVALIDO';
  }
}

// Sem 0/O, 1/I/L, U: fácil de ditar e digitar. 16 caracteres ≈ 78 bits (não dá para adivinhar).
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export function newVerificationCode(): string {
  const chars = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/** Normaliza o que a pessoa digitou (minúsculas, espaços, sem hífens) para o formato XXXX-XXXX-XXXX-XXXX. */
export function normalizeVerificationCode(input: string): string | null {
  const clean = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (clean.length !== 16 || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  return clean.match(/.{4}/g)!.join('-');
}
