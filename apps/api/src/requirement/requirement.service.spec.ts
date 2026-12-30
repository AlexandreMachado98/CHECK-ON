import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';
import { UNIT_SCOPE_KEY } from '../common/unit-scope';
import { RequirementService } from './requirement.service';
import { SUGGESTED_REQUIREMENTS, addDaysIso, todayIso } from './requirement-rules';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const today = todayIso();
const REQ = { id: 'r1', unitId: null as string | null, isActive: true, indicator: null as string | null, frequencyDays: 30, lastCheckAt: null, nextCheckAt: day(today) };

function service({ requirement = REQ, unitIds = null as string[] | null, latest = null as { checkedAt: Date; result: string } | null, existingTitles = [] as string[] } = {}) {
  vi.spyOn(ClsServiceManager, 'getClsService').mockReturnValue({ get: (key: string) => (key === UNIT_SCOPE_KEY ? (unitIds ? { unitIds } : undefined) : 't1') } as never);
  const tx = {
    requirementCheck: {
      create: vi.fn(({ data }) => Promise.resolve({ id: 'c1', actionDoneAt: null, actionPlan: null, actionDueAt: null, ...data })),
      delete: vi.fn().mockResolvedValue({}),
      findFirst: vi.fn().mockResolvedValue(latest),
    },
    legalRequirement: {
      findFirst: vi.fn().mockResolvedValue({ frequencyDays: requirement.frequencyDays, createdAt: new Date() }),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    legalRequirement: {
      findFirst: vi.fn().mockResolvedValue(requirement),
      findMany: vi.fn().mockResolvedValue(existingTitles.map((title) => ({ title }))),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({}),
    },
    requirementCheck: { findFirst: vi.fn(), update: vi.fn(({ data }) => Promise.resolve({ id: 'c1', checkedAt: day(today), actionDueAt: null, actionPlan: 'x', ...data })) },
    unit: { findFirst: vi.fn().mockResolvedValue({ id: 'u-norte' }) },
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestora Ana' }) },
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const storage = { isChecklistPhotoUrl: vi.fn((u: string) => u.startsWith('ok:')), canonicalUrl: vi.fn((u: string) => u) };
  return { svc: new RequirementService(prisma as never, storage as never, {} as never), prisma, tx };
}

afterEach(() => vi.restoreAllMocks());

describe('Requisitos — verificação', () => {
  it('"atende" pede evidência; com foto ou documento grava e reagenda pela periodicidade', async () => {
    await expect(service().svc.createCheck('r1', { checkedAt: today, result: 'ATENDE' }, { id: 'u1' })).rejects.toThrow('evidência');

    const latest = { checkedAt: day(today), result: 'ATENDE' };
    const { svc, tx } = service({ latest });
    const res = await svc.createCheck('r1', { checkedAt: today, result: 'ATENDE', evidenceUrls: ['ok:foto'], notes: ' tudo certo ' }, { id: 'u1' });
    expect(res).toMatchObject({ result: 'ATENDE', evidenceUrls: ['ok:foto'], notes: 'tudo certo', byName: 'Gestora Ana', checkedAt: today });
    expect(tx.legalRequirement.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { lastCheckAt: day(today), lastResult: 'ATENDE', nextCheckAt: day(addDaysIso(today, 30)) },
    });
  });

  it('foto que não veio desta plataforma é recusada', async () => {
    await expect(service().svc.createCheck('r1', { checkedAt: today, result: 'ATENDE', evidenceUrls: ['http://fora/foto.jpg'] }, { id: 'u1' })).rejects.toThrow('não foi enviada');
  });

  it('"não atende" e "parcial" exigem ação corretiva com responsável e prazo', async () => {
    const base = { checkedAt: today, result: 'NAO_ATENDE' };
    const { svc } = service();
    await expect(svc.createCheck('r1', base, { id: 'u1' })).rejects.toThrow('ação corretiva');
    await expect(svc.createCheck('r1', { ...base, actionPlan: 'Renovar as CNHs vencidas', actionDueAt: addDaysIso(today, 10) }, { id: 'u1' })).rejects.toThrow('responsável');
    await expect(svc.createCheck('r1', { ...base, actionPlan: 'Renovar as CNHs vencidas', actionOwner: 'RH' }, { id: 'u1' })).rejects.toThrow('prazo');
    await expect(svc.createCheck('r1', { ...base, actionPlan: 'Renovar as CNHs vencidas', actionOwner: 'RH', actionDueAt: addDaysIso(today, -1) }, { id: 'u1' })).rejects.toThrow('depois da verificação');

    const ok = service();
    const res = await ok.svc.createCheck('r1', { checkedAt: today, result: 'PARCIAL', actionPlan: ' Renovar as CNHs vencidas ', actionOwner: 'RH', actionDueAt: addDaysIso(today, 10) }, { id: 'u1' });
    expect(res).toMatchObject({ result: 'PARCIAL', actionPlan: 'Renovar as CNHs vencidas', actionOwner: 'RH', actionDueAt: addDaysIso(today, 10) });
  });

  it('recusa data no futuro', async () => {
    await expect(service().svc.createCheck('r1', { checkedAt: addDaysIso(today, 1), result: 'ATENDE', evidenceRef: 'Pasta 3' }, { id: 'u1' })).rejects.toThrow('futuro');
  });

  it('excluir a única verificação volta o requisito para "a verificar hoje"', async () => {
    const { svc, prisma, tx } = service();
    prisma.requirementCheck.findFirst.mockResolvedValue({ id: 'c1', requirementId: 'r1' });
    await svc.removeCheck('c1');
    expect(tx.legalRequirement.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { lastCheckAt: null, lastResult: null, nextCheckAt: day(today) } });
  });

  it('concluir a ação guarda o que foi feito e quem fez; não conclui duas vezes', async () => {
    const { svc, prisma } = service();
    prisma.requirementCheck.findFirst.mockResolvedValue({ id: 'c1', actionPlan: 'Renovar', actionDoneAt: null });
    await expect(svc.completeAction('c1', { note: 'CNHs renovadas' }, { id: 'u1' })).resolves.toMatchObject({ actionDoneNote: 'CNHs renovadas', actionDoneBy: 'Gestora Ana' });
    prisma.requirementCheck.findFirst.mockResolvedValue({ id: 'c1', actionPlan: 'Renovar', actionDoneAt: new Date() });
    await expect(svc.completeAction('c1', { note: 'de novo' }, { id: 'u1' })).rejects.toThrow('já foi concluída');
  });
});

describe('Requisitos — frente de trabalho', () => {
  it('gestor limitado a frentes não cria nem altera requisito da empresa toda', async () => {
    const gestor = service({ unitIds: ['u-norte'] });
    await expect(gestor.svc.create({ kind: 'LEGAL', title: 'CNH válida', source: 'CTB', responsible: 'RH', frequencyDays: 90 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(gestor.svc.remove('r1')).rejects.toThrow('Só o administrador');
    const own = service({ unitIds: ['u-norte'], requirement: { ...REQ, unitId: 'u-norte' } });
    await expect(own.svc.remove('r1')).resolves.toEqual({ ok: true });
  });

  it('sugeridos: cria só os que faltam na frente', async () => {
    const { svc, prisma } = service({ existingTitles: [SUGGESTED_REQUIREMENTS[0].title] });
    const res = await svc.suggest({ responsible: 'Gestor da frota' });
    expect(res.created).toBe(SUGGESTED_REQUIREMENTS.length - 1);
    const data = prisma.legalRequirement.createMany.mock.calls[0][0].data as Array<{ title: string; responsible: string; unitId: null; nextCheckAt: Date }>;
    expect(data.some((d) => d.title === SUGGESTED_REQUIREMENTS[0].title)).toBe(false);
    expect(data[0]).toMatchObject({ responsible: 'Gestor da frota', unitId: null, nextCheckAt: day(today) });
  });
});
