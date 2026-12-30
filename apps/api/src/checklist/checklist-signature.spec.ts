import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as bcrypt from 'bcrypt';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { ChecklistSignatureService, checklistContentHash } from './checklist-signature.service';
import { checkSeal, newVerificationCode, normalizeVerificationCode, resetSealKeys, sealSignature } from './signature-seal';

const base = {
  id: 'c1', completedAt: new Date('2026-12-20T10:00:00Z'), vehicleId: 'v1', driverId: 'd1', odometerKm: 1000, signatureUrl: 'sig.png',
  answers: [
    { itemId: 'b', isCompliant: true, notApplicable: false, textValue: null, numberValue: null, observations: null, photoUrl: null, photoUrls: [] },
    { itemId: 'a', isCompliant: false, notApplicable: false, textValue: null, numberValue: null, observations: 'pneu careca', photoUrl: 'p.jpg', photoUrls: ['p.jpg'] },
  ],
};

let hash = '';
beforeAll(async () => {
  hash = await bcrypt.hash('senha-certa', 4);
});

describe('checklistContentHash', () => {
  it('é o mesmo para o mesmo conteúdo, em qualquer ordem das respostas', () => {
    expect(checklistContentHash(base)).toBe(checklistContentHash({ ...base, answers: [...base.answers].reverse() }));
    expect(checklistContentHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('muda quando uma resposta muda', () => {
    const changed = { ...base, answers: [base.answers[0], { ...base.answers[1], observations: 'pneu ok' }] };
    expect(checklistContentHash(changed)).not.toBe(checklistContentHash(base));
  });
});

describe('código de verificação e selo', () => {
  it('gera códigos XXXX-XXXX-XXXX-XXXX e aceita o que a pessoa digitar sem hífen e em minúsculas', () => {
    const code = newVerificationCode();
    expect(code).toMatch(/^[2-9A-Z]{4}(-[2-9A-Z]{4}){3}$/);
    expect(normalizeVerificationCode(code.replace(/-/g, ' ').toLowerCase())).toBe(code);
    expect(normalizeVerificationCode('ABC')).toBeNull();
    expect(normalizeVerificationCode('0000-0000-0000-0000')).toBeNull();
  });
  it('o selo confere com os mesmos dados e quebra se qualquer um mudar', () => {
    const p = { code: 'ABCD-EFGH-JKMN-PQRS', tenantId: 't1', checklistId: 'c1', userId: 'u1', userName: 'Ana', role: 'TST', email: 'ana@x.com', contentHash: 'h', signedAt: new Date('2026-12-30T10:00:00Z'), ip: null };
    const { seal, keyId } = sealSignature(p);
    expect(checkSeal(p, seal, keyId)).toBe('VALIDO');
    expect(checkSeal({ ...p, userName: 'Outra' }, seal, keyId)).toBe('INVALIDO');
    expect(checkSeal({ ...p, signedAt: new Date('2026-12-30T10:00:01Z') }, seal, keyId)).toBe('INVALIDO');
    expect(checkSeal(p, seal, 'outra-chave')).toBe('CHAVE_ANTERIOR');
    expect(checkSeal(p, null, keyId)).toBe('INVALIDO');
  });
  it('com SIGNATURE_SEAL_KEY definida, usa a chave dela (outra chave, outro id)', () => {
    const before = sealSignature({ code: 'X', tenantId: 't', checklistId: 'c', userId: 'u', userName: 'n', role: 'r', email: null, contentHash: 'h', signedAt: new Date(0), ip: null }).keyId;
    process.env.SIGNATURE_SEAL_KEY = 'a'.repeat(64);
    resetSealKeys();
    try {
      expect(sealSignature({ code: 'X', tenantId: 't', checklistId: 'c', userId: 'u', userName: 'n', role: 'r', email: null, contentHash: 'h', signedAt: new Date(0), ip: null }).keyId).not.toBe(before);
    } finally {
      delete process.env.SIGNATURE_SEAL_KEY;
      resetSealKeys();
    }
  });
});

function service(opts: { status?: string; existing?: boolean; failed?: number; lockedUntil?: Date | null } = {}) {
  const created: Record<string, unknown>[] = [];
  const prisma = {
    user: {
      findFirst: vi.fn().mockImplementation(() => Promise.resolve({ name: 'Ana TST', email: 'ana@empresa.com', passwordHash: hash, failedLoginCount: opts.failed ?? 0, lockedUntil: opts.lockedUntil ?? null, role: { name: 'TST' } })),
      update: vi.fn().mockResolvedValue({}),
    },
    checklist: { findFirst: vi.fn().mockResolvedValue({ ...base, status: opts.status ?? 'COMPLETED', vehicle: { plate: 'ABC1D23', prefix: '101' }, driver: { name: 'Daniela Souza Martins' }, template: { name: 'Diário' } }) },
    checklistSignature: {
      findFirst: vi.fn().mockResolvedValue(opts.existing ? { id: 's0' } : null),
      create: vi.fn().mockImplementation(({ data }) => { created.push({ id: 's1', tenantId: 't1', imageUrl: null, ...data }); return Promise.resolve({}); }),
      findMany: vi.fn().mockImplementation(() => Promise.resolve(created)),
      findUnique: vi.fn().mockImplementation(({ where }) => Promise.resolve(created.find((c) => c.code === where.code) ?? null)),
    },
    tenant: { findFirst: vi.fn().mockResolvedValue({ name: 'Empresa Alpha' }) },
    $queryRaw: vi.fn().mockResolvedValue([{ count: 0 }]),
    $executeRaw: vi.fn().mockResolvedValue(0),
  };
  return { svc: new ChecklistSignatureService(prisma as never), prisma, created };
}
const tst = { id: 'u1', role: 'TST', tenantId: 't1', ip: '10.0.0.1', userAgent: 'Chrome' };
const ok = { password: 'senha-certa', accept: true };

describe('ChecklistSignatureService.sign (assinatura eletrônica avançada)', () => {
  it('com a senha certa e o aceite, grava código, selo, e-mail, IP, navegador e o código do conteúdo', async () => {
    const { svc, created } = service();
    const list = await svc.sign('c1', tst, ok);
    expect(created[0]).toMatchObject({ checklistId: 'c1', userId: 'u1', userName: 'Ana TST', role: 'TST', method: 'AVANCADA', email: 'ana@empresa.com', ip: '10.0.0.1', userAgent: 'Chrome' });
    expect(created[0].contentHash).toBe(checklistContentHash(base));
    expect(created[0].code).toMatch(/^[2-9A-Z]{4}(-[2-9A-Z]{4}){3}$/);
    expect(created[0]).not.toHaveProperty('imageUrl', expect.any(String));
    expect(list[0]).toMatchObject({ method: 'AVANCADA', seal: 'VALIDO', intact: true, roleLabel: 'Técnico de segurança (TST)' });
  });
  it('grava o perfil do cadastro (TST), mesmo que o login chegue como Supervisor', async () => {
    const { svc, created } = service();
    await svc.sign('c1', { ...tst, role: 'SUPERVISOR' }, ok);
    expect(created[0].role).toBe('TST');
  });
  it('Supervisor, TST, gestor e administrador assinam; motorista e super admin não', async () => {
    await expect(service().svc.sign('c1', { ...tst, role: 'MOTORISTA' }, ok)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service().svc.sign('c1', { ...tst, role: 'SUPER_ADMIN' }, ok)).rejects.toBeInstanceOf(ForbiddenException);
    for (const role of ['SUPERVISOR', 'GESTOR', 'ADMIN_EMPRESA']) await expect(service().svc.sign('c1', { ...tst, role }, ok)).resolves.toBeDefined();
  });
  it('sem aceite ou sem senha, não assina', async () => {
    await expect(service().svc.sign('c1', tst, { password: 'senha-certa', accept: false })).rejects.toThrow(/declaração/);
    await expect(service().svc.sign('c1', tst, { password: '', accept: true })).rejects.toThrow(/senha/);
  });
  it('senha errada: 400 (não derruba a sessão), conta a tentativa e não grava', async () => {
    const { svc, prisma, created } = service({ failed: 1 });
    await expect(svc.sign('c1', tst, { password: 'errada', accept: true })).rejects.toThrow(/Senha incorreta/);
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { failedLoginCount: 2 } });
    expect(created).toHaveLength(0);
  });
  it('na 5ª senha errada trava a conta por 15 minutos; travada, recusa com 429', async () => {
    const { svc, prisma } = service({ failed: 4 });
    await expect(svc.sign('c1', tst, { password: 'errada', accept: true })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update.mock.calls[0][0].data.lockedUntil).toBeInstanceOf(Date);
    const locked = service({ lockedUntil: new Date(Date.now() + 5 * 60_000) });
    const error = await locked.svc.sign('c1', tst, ok).catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });
  it('não assina inspeção em andamento; a mesma pessoa não assina duas vezes', async () => {
    await expect(service({ status: 'IN_PROGRESS' }).svc.sign('c1', tst, ok)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service({ existing: true }).svc.sign('c1', tst, ok)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('ChecklistSignatureService.verify (página pública)', () => {
  it('assinatura existente e checklist igual: VALIDA, com o mínimo de dados pessoais', async () => {
    const { svc, created } = service();
    await svc.sign('c1', tst, ok);
    const result = await svc.verify(String(created[0].code).replace(/-/g, '').toLowerCase(), '1.1.1.1');
    expect(result).toMatchObject({ status: 'VALIDA', seal: 'VALIDO', intact: true, companyName: 'Empresa Alpha' });
    expect(result.signer).toEqual({ name: 'Ana TST', role: 'TST', roleLabel: 'Técnico de segurança (TST)', email: 'an***@empresa.com' });
    expect(result.checklist).toMatchObject({ vehicle: '101 · ABC1D23', driverName: 'Daniela M.', templateName: 'Diário' });
    expect(JSON.stringify(result)).not.toContain('10.0.0.1');
  });
  it('registro mexido no banco: INVALIDA; checklist alterado depois: ALTERADA', async () => {
    const tampered = service();
    await tampered.svc.sign('c1', tst, ok);
    tampered.created[0].userName = 'Outra pessoa';
    expect((await tampered.svc.verify(String(tampered.created[0].code))).status).toBe('INVALIDA');

    const changed = service();
    await changed.svc.sign('c1', tst, ok);
    changed.prisma.checklist.findFirst.mockResolvedValue({ ...base, odometerKm: 2000, vehicle: null, driver: null, template: null });
    expect((await changed.svc.verify(String(changed.created[0].code))).status).toBe('ALTERADA');
  });
  it('código inválido ou inexistente: 404', async () => {
    await expect(service().svc.verify('abc')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service().svc.verify('2222-3333-4444-5555')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ChecklistSignatureService.revoke (excluir assinatura)', () => {
  function revokeService(signature: { userId: string; revokedAt?: Date | null } | null) {
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor Alpha', passwordHash: hash, failedLoginCount: 0, lockedUntil: null }), update: vi.fn().mockResolvedValue({}) },
      checklist: { findFirst: vi.fn().mockResolvedValue(base) },
      checklistSignature: {
        findFirst: vi.fn().mockResolvedValue(signature ? { id: 's1', revokedAt: null, ...signature } : null),
        update: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $queryRaw: vi.fn(), $executeRaw: vi.fn(),
    };
    return { svc: new ChecklistSignatureService(prisma as never), prisma };
  }
  const gestor = { id: 'g1', role: 'GESTOR', tenantId: 't1' };
  const input = { password: 'senha-certa', reason: 'Assinei a inspeção errada' };

  it('quem assinou exclui a própria; fica registrado quem, quando e o motivo', async () => {
    const { svc, prisma } = revokeService({ userId: 'u1' });
    await svc.revoke('c1', 's1', { id: 'u1', role: 'SUPERVISOR', tenantId: 't1' }, input);
    const data = prisma.checklistSignature.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ revokedById: 'u1', revokedByName: 'Gestor Alpha', revokedReason: 'Assinei a inspeção errada' });
    expect(data.revokedAt).toBeInstanceOf(Date);
  });
  it('gestor e administrador excluem a de outra pessoa; supervisor e TST não', async () => {
    await expect(revokeService({ userId: 'u1' }).svc.revoke('c1', 's1', gestor, input)).resolves.toBeDefined();
    await expect(revokeService({ userId: 'u1' }).svc.revoke('c1', 's1', { ...gestor, role: 'ADMIN_EMPRESA' }, input)).resolves.toBeDefined();
    await expect(revokeService({ userId: 'u1' }).svc.revoke('c1', 's1', { id: 'u2', role: 'SUPERVISOR', tenantId: 't1' }, input)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(revokeService({ userId: 'u1' }).svc.revoke('c1', 's1', { id: 'u2', role: 'MOTORISTA', tenantId: 't1' }, input)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('pede motivo e senha certa; não exclui duas vezes nem assinatura de outro checklist', async () => {
    await expect(revokeService({ userId: 'g1' }).svc.revoke('c1', 's1', gestor, { ...input, reason: 'ok' })).rejects.toThrow(/motivo/);
    const wrong = revokeService({ userId: 'g1' });
    await expect(wrong.svc.revoke('c1', 's1', gestor, { ...input, password: 'errada' })).rejects.toThrow(/não foi excluída/);
    expect(wrong.prisma.checklistSignature.update).not.toHaveBeenCalled();
    await expect(revokeService({ userId: 'g1', revokedAt: new Date() }).svc.revoke('c1', 's1', gestor, input)).rejects.toBeInstanceOf(ConflictException);
    await expect(revokeService(null).svc.revoke('c1', 's1', gestor, input)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('excluída, a página de verificação mostra REVOGADA com o motivo', async () => {
    const { svc, created } = service();
    await svc.sign('c1', tst, ok);
    Object.assign(created[0], { revokedAt: new Date(), revokedByName: 'Gestor Alpha', revokedReason: 'Assinei a inspeção errada' });
    const result = await svc.verify(String(created[0].code));
    expect(result.status).toBe('REVOGADA');
    expect(result.revoked).toMatchObject({ byName: 'Gestor Alpha', reason: 'Assinei a inspeção errada' });
  });
});
