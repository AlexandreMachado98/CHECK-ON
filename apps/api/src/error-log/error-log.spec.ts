import { describe, expect, it, vi } from 'vitest';
import { cleanPath, ErrorLogService, fingerprintOf, scrub } from './error-log';

describe('Erros do sistema', () => {
  it('tira dados pessoais e ids do texto', () => {
    expect(scrub('falhou para ana@x.com com cpf 123.456.789-00 e id 3f1c2a9e-1b2c-4d5e-8f90-123456789abc')).toBe('falhou para <email> com cpf <cpf> e id :id');
    expect(scrub('Authorization: Bearer abc.def')).toBe('Authorization: Bearer <token>');
    expect(cleanPath('/api/vehicles/3f1c2a9e-1b2c-4d5e-8f90-123456789abc?x=1')).toBe('/api/vehicles/:id');
  });

  it('o mesmo erro com ids diferentes tem a mesma assinatura', () => {
    const a = fingerprintOf({ source: 'API', message: 'quebrou no 3f1c2a9e-1b2c-4d5e-8f90-123456789abc', path: '/a/3f1c2a9e-1b2c-4d5e-8f90-123456789abc' });
    const b = fingerprintOf({ source: 'API', message: 'quebrou no 9f1c2a9e-1b2c-4d5e-8f90-123456789abc', path: '/a/9f1c2a9e-1b2c-4d5e-8f90-123456789abc' });
    expect(a).toBe(b);
    expect(fingerprintOf({ source: 'APP', message: 'quebrou', path: '/a' })).not.toBe(fingerprintOf({ source: 'API', message: 'quebrou', path: '/a' }));
  });

  it('registrar nunca lança erro, mesmo com o banco fora', async () => {
    const prisma = { errorEvent: { upsert: vi.fn().mockRejectedValue(new Error('banco fora')), deleteMany: vi.fn() } };
    await expect(new ErrorLogService(prisma as never).record({ source: 'API', message: 'x' })).resolves.toBeUndefined();
  });

  it('limita os envios do portal/app por usuário', () => {
    const s = new ErrorLogService({} as never);
    const results = Array.from({ length: 25 }, () => s.allowClient('u1'));
    expect(results.filter(Boolean)).toHaveLength(20);
  });
});

describe('Filtro geral da API', () => {
  const host = (path = '/api/x') => ({
    switchToHttp: () => ({ getRequest: () => ({ method: 'GET', path, originalUrl: path, headers: {}, user: { id: 'u1', tenantId: 't1' } }), getResponse: () => ({}) }),
    getArgByIndex: () => ({}),
    getArgs: () => [],
    getType: () => 'http',
  });

  it('registra o erro inesperado (500) e não registra avisos como 404', async () => {
    const { ClientAbortFilter } = await import('../common/client-abort.filter');
    const { NotFoundException } = await import('@nestjs/common');
    const record = vi.fn().mockResolvedValue(undefined);
    const filter = new ClientAbortFilter({ reply: vi.fn(), isHeadersSent: vi.fn(), end: vi.fn() } as never, { record } as never);
    try { filter.catch(new Error('quebrou'), host() as never); } catch { /* resposta simulada */ }
    try { filter.catch(new NotFoundException('não achei'), host() as never); } catch { /* resposta simulada */ }
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0][0]).toMatchObject({ source: 'API', message: 'quebrou', status: 500, tenantId: 't1', userId: 'u1' });
  });
});
