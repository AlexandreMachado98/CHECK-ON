import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ChecklistSignatureService, checklistContentHash } from './checklist-signature.service';

const base = {
  id: 'c1', completedAt: new Date('2026-12-20T10:00:00Z'), vehicleId: 'v1', driverId: 'd1', odometerKm: 1000, signatureUrl: 'sig.png',
  answers: [
    { itemId: 'b', isCompliant: true, notApplicable: false, textValue: null, numberValue: null, observations: null, photoUrl: null, photoUrls: [] },
    { itemId: 'a', isCompliant: false, notApplicable: false, textValue: null, numberValue: null, observations: 'pneu careca', photoUrl: 'p.jpg', photoUrls: ['p.jpg'] },
  ],
};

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

function service(opts: { status?: string; signatureUrl?: string | null; existing?: boolean } = {}) {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Ana TST', role: { name: 'TST' }, signatureUrl: opts.signatureUrl === undefined ? 'mine.png' : opts.signatureUrl }) },
    checklist: { findFirst: vi.fn().mockResolvedValue({ ...base, status: opts.status ?? 'COMPLETED' }) },
    checklistSignature: {
      findFirst: vi.fn().mockResolvedValue(opts.existing ? { id: 's0' } : null),
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  return { svc: new ChecklistSignatureService(prisma as never, {} as never), prisma };
}
const tst = { id: 'u1', role: 'TST', tenantId: 't1', ip: '10.0.0.1', userAgent: 'Chrome' };

describe('ChecklistSignatureService.sign', () => {
  it('grava a assinatura do TST com a cópia da imagem, o código do conteúdo, IP e navegador', async () => {
    const { svc, prisma } = service();
    await svc.sign('c1', tst);
    const data = prisma.checklistSignature.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ checklistId: 'c1', userId: 'u1', userName: 'Ana TST', role: 'TST', imageUrl: 'mine.png', ip: '10.0.0.1', userAgent: 'Chrome' });
    expect(data.contentHash).toBe(checklistContentHash(base));
  });
  it('grava o perfil do cadastro (TST), mesmo que o login chegue como Supervisor', async () => {
    const { svc, prisma } = service();
    await svc.sign('c1', { ...tst, role: 'SUPERVISOR' });
    expect(prisma.checklistSignature.create.mock.calls[0][0].data.role).toBe('TST');
  });
  it('Supervisor, TST, gestor e administrador assinam; motorista não', async () => {
    const { svc } = service();
    await expect(svc.sign('c1', { ...tst, role: 'MOTORISTA' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.sign('c1', { ...tst, role: 'SUPER_ADMIN' })).rejects.toBeInstanceOf(ForbiddenException);
    for (const role of ['SUPERVISOR', 'GESTOR', 'ADMIN_EMPRESA']) await expect(svc.sign('c1', { ...tst, role })).resolves.toBeDefined();
  });
  it('não assina inspeção em andamento nem sem assinatura cadastrada', async () => {
    await expect(service({ status: 'IN_PROGRESS' }).svc.sign('c1', tst)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service({ signatureUrl: null }).svc.sign('c1', tst)).rejects.toThrow(/Cadastre a sua assinatura/);
  });
  it('a mesma pessoa não assina duas vezes', async () => {
    await expect(service({ existing: true }).svc.sign('c1', tst)).rejects.toBeInstanceOf(ConflictException);
  });
});
