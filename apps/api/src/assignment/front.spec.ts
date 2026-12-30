import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AssignmentService } from './assignment';

const driver = '11111111-1111-4111-8111-111111111111';
const front = '66666666-6666-4666-8666-666666666666';

function build(found: unknown = { id: front, name: 'Preparo de Solo', unitId: 'u2' }) {
  const prisma = {
    workFront: { findFirst: vi.fn().mockResolvedValue(found) },
    employee: { findMany: vi.fn().mockResolvedValue([{ id: driver }]) },
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor Ana' }) },
    assignment: { updateMany: vi.fn().mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 10 }) },
    scheduleMark: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return { service: new AssignmentService(prisma as never, { get: () => 't1' } as never), prisma };
}

describe('frente de trabalho pela coluna ROTA', () => {
  it('muda a frente nos dias do mês a partir do dia escolhido e tira veículo de outro contrato', async () => {
    const { service, prisma } = build();
    const out = await service.setFront({ driverIds: [driver], month: '2026-12', workFrontId: front, from: '2026-12-10' }, 'u');
    expect(out).toEqual({ front: 'Preparo de Solo', days: 10, vehiclesCleared: 2 });
    const [clear, set] = prisma.assignment.updateMany.mock.calls.map((c) => c[0]);
    expect(clear.where.vehicle).toEqual({ fleet: { unitId: { not: 'u2' } } });
    expect(clear.data).toEqual({ vehicleId: null });
    expect(set.where.day.gte.toISOString().slice(0, 10)).toBe('2026-12-10');
    expect(set.where.day.lte.toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(set.data).toEqual({ workFrontId: front, updatedByName: 'Gestor Ana' });
  });

  it('sem dia de início vale o mês todo; frente inexistente e dia fora do mês são recusados', async () => {
    const { service, prisma } = build();
    await service.setFront({ driverIds: [driver], month: '2026-12', workFrontId: front }, 'u');
    expect(prisma.assignment.updateMany.mock.calls[1][0].where.day.gte.toISOString().slice(0, 10)).toBe('2026-12-01');
    await expect(build(null).service.setFront({ driverIds: [driver], month: '2026-12', workFrontId: front }, 'u')).rejects.toBeInstanceOf(NotFoundException);
    await expect(build().service.setFront({ driverIds: [driver], month: '2026-12', workFrontId: front, from: '2027-01-02' }, 'u')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('polimento da escala gerada', () => {
  it('o 1x1 continua o ciclo na virada do mês (não trabalha dois dias seguidos)', async () => {
    const { autoWorkDays, monthDays } = await import('./assignment');
    for (const idx of [0, 1]) {
      const dec = autoWorkDays(monthDays('2026-12'), '1X1', idx, true);
      const jan = autoWorkDays(monthDays('2027-01'), '1X1', idx, true);
      expect(dec.includes('2026-12-31') && jan.includes('2027-01-01')).toBe(false);
      expect(dec.includes('2026-12-31') || jan.includes('2027-01-01')).toBe(true);
    }
  });

  it('veículo inativo, frente inativa e veículo já usado no dia ficam fora', async () => {
    const prisma = {
      vehicle: { findMany: vi.fn().mockResolvedValue([{ id: 'v1' }, { id: 'v2' }]) },
      workFront: { findMany: vi.fn().mockResolvedValue([{ id: 'f1' }]) },
      assignment: { findMany: vi.fn().mockResolvedValue([{ day: new Date('2026-12-02T00:00:00Z'), vehicleId: 'v2' }]) },
    };
    const refs = await new AssignmentService(prisma as never, { get: () => 't1' } as never).usableRefs(['2026-12-01', '2026-12-31']);
    expect(refs.take('2026-12-01', 'v1', 'f1')).toEqual({ vehicleId: 'v1', workFrontId: 'f1' });
    expect(refs.take('2026-12-01', 'v1', 'f9')).toEqual({ vehicleId: null, workFrontId: null });
    expect(refs.take('2026-12-02', 'v2', null)).toEqual({ vehicleId: null, workFrontId: null });
    expect(refs.take('2026-12-03', 'v9', null).vehicleId).toBeNull();
  });
});

describe('turno, veículo e legenda pela grade', () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  it('turno: muda o horário dos dias de escala; fora da lei pede o risco assumido', async () => {
    const { legendItems } = await import('./assignment');
    expect(legendItems({ F: 'Folga remunerada', X: '' })).toEqual([{ code: 'F', label: 'Folga remunerada', kind: null, color: null, alias: null }]);
    const prisma = {
      assignment: {
        findMany: vi.fn((args: { select: { driver?: unknown } }) => Promise.resolve(args.select.driver ? [{ driverId: driver, day: d('2026-12-10'), driver: { name: 'Ana' } }] : [])),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor' }) },
    };
    const service = new AssignmentService(prisma as never, { get: () => 't1' } as never);
    // Turno de 07:00 a 16:00: dentro da lei, grava direto.
    const ok = await service.setShift({ driverIds: [driver], month: '2026-12', start: '07:00', end: '16:00', from: '2026-12-10' }, 'u');
    expect(ok.days).toBe(1);
    expect(prisma.assignment.updateMany.mock.calls[0][0].data).toMatchObject({ shiftStart: '07:00', shiftEnd: '16:00' });
    // 12 h seguidas: fora da lei sem acordo; só grava com o risco assumido e justificativa.
    const err = await service.setShift({ driverIds: [driver], month: '2026-12', start: '19:00', end: '07:00' }, 'u').catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'LEGAL_RISK' });
    await service.setShift({ driverIds: [driver], month: '2026-12', start: '19:00', end: '07:00', acceptRisk: true, riskNote: 'Cobertura acordada com o sindicato' }, 'u');
    expect(prisma.assignment.updateMany.mock.calls[1][0].data).toMatchObject({ shiftStart: '19:00', riskNote: 'Cobertura acordada com o sindicato' });
  });

  it('veículo: recusa se já está com outro motorista no mesmo horário', async () => {
    const prisma = {
      vehicle: { findFirst: vi.fn().mockResolvedValue({ id: 'v1', plate: 'ABC1D23', fleet: { unitId: 'u1' } }) },
      user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor' }) },
      assignment: {
        findMany: vi.fn()
          .mockResolvedValueOnce([{ day: d('2026-12-10'), shiftStart: '07:00', shiftEnd: '16:00' }])
          .mockResolvedValueOnce([{ day: d('2026-12-10'), shiftStart: '08:00', shiftEnd: '17:00', driver: { name: 'Beto' } }]),
        updateMany: vi.fn(),
      },
      $transaction: vi.fn(),
    };
    const service = new AssignmentService(prisma as never, { get: () => 't1' } as never);
    await expect(service.setVehicle({ driverIds: [driver], month: '2026-12', vehicleId: '77777777-7777-4777-8777-777777777777' }, 'u')).rejects.toThrow('10/12 com Beto');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('escala automática por frente de trabalho', () => {
  const other = '22222222-2222-4222-8222-222222222222';
  function auto(last: unknown) {
    const prisma = {
      workFront: { findFirst: vi.fn().mockResolvedValue({ id: front, unitId: 'u2' }), findMany: vi.fn().mockResolvedValue([{ id: front }]) },
      // 1ª: veículos ativos; 2ª: veículos do contrato da frente (v1 é de outro contrato).
      vehicle: { findMany: vi.fn().mockResolvedValueOnce([{ id: 'v1' }]).mockResolvedValue([]) },
      employee: { findMany: vi.fn().mockResolvedValue([{ id: driver, name: 'Ana', workScale: '5X2' }, { id: other, name: 'Bia', workScale: '5X2' }]) },
      user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor Ana' }) },
      assignment: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(last),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      scheduleMark: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    return { service: new AssignmentService(prisma as never, { get: () => 't1' } as never), prisma };
  }

  it('usa a frente escolhida e a jornada de cada colaborador; veículo de outro contrato sai', async () => {
    const { service, prisma } = auto({ shiftStart: '22:00', shiftEnd: '06:00', vehicleId: 'v1', workFrontId: 'old', destinationName: 'Usina' });
    await service.autoSchedule({ month: '2027-03', driverIds: [driver, other], workFrontId: front, shifts: [{ driverId: driver, start: '06:00', end: '14:00' }, { driverId: other, start: '14:00', end: '22:00' }] }, 'u');
    const [ana, bia] = prisma.assignment.createMany.mock.calls.map((c) => c[0].data);
    expect(ana[0]).toMatchObject({ driverId: driver, shiftStart: '06:00', shiftEnd: '14:00', workFrontId: front, vehicleId: null, destinationName: null });
    expect(bia[0]).toMatchObject({ driverId: other, shiftStart: '14:00', shiftEnd: '22:00', workFrontId: front });
  });

  it('frente inexistente é recusada', async () => {
    const { service, prisma } = auto(null);
    prisma.workFront.findFirst.mockResolvedValue(null);
    await expect(service.autoSchedule({ month: '2027-03', driverIds: [driver], workFrontId: front }, 'u')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('escala automática: refaz o mês no padrão e continua a sequência', () => {
  it('continua as folgas de onde a pessoa parou (5X2 espalhado)', async () => {
    const { continuingIndex, isAutoWorkDay } = await import('./assignment');
    // Novembro: folgou quarta e quinta (índice 2: segunda = 0).
    const window = Array.from({ length: 14 }, (_, k) => new Date(Date.UTC(2026, 10, 17 + k)).toISOString().slice(0, 10));
    const history = new Set(window.filter((d) => isAutoWorkDay(d, '5X2', 2, true)));
    expect(continuingIndex('5X2', true, window, history, 0)).toBe(2);
    // Sem histórico: usa a posição na lista.
    expect(continuingIndex('5X2', true, window, new Set(), 4)).toBe(4);
  });

  it('mês bagunçado (todos os dias D1): apaga os dias de folga do padrão e mantém o resto', async () => {
    const driver = '11111111-1111-4111-8111-111111111111';
    const days = Array.from({ length: 31 }, (_, k) => `2030-01-${String(k + 1).padStart(2, '0')}`);
    const filledMonth = days.map((d) => ({ driverId: driver, day: new Date(`${d}T00:00:00Z`), vehicleId: null, workFrontId: null, destinationName: null, shiftStart: '07:00', shiftEnd: '16:00' }));
    const prisma = {
      workFront: { findMany: vi.fn().mockResolvedValue([]) },
      vehicle: { findMany: vi.fn().mockResolvedValue([]) },
      employee: { findMany: vi.fn().mockResolvedValue([{ id: driver, name: 'Ana', workScale: '5X2' }]) },
      user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor' }) },
      assignment: {
        // 1ª: dias do mês; 2ª: dias usados (veículos); depois: escala para a conferência da lei.
        findMany: vi.fn().mockResolvedValueOnce(filledMonth).mockResolvedValueOnce([]).mockResolvedValue(filledMonth.map((r) => ({ day: r.day, shiftStart: '07:00', shiftEnd: '16:00' }))),
        findFirst: vi.fn().mockResolvedValue(null),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      scheduleMark: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    const service = new AssignmentService(prisma as never, { get: () => 't1' } as never);
    const out = await service.autoSchedule({ month: '2030-01', driverIds: [driver], defaultScale: '5X2', spread: false, replace: true }, 'u');
    expect(out.blocked).toEqual([]);
    // Janeiro de 2030: 4 sábados e 4 domingos voltam a ser folga; os 23 dias úteis ficam como estavam.
    expect(out.removed).toBe(8);
    expect(out.days).toBe(0);
    const removedDays = prisma.assignment.deleteMany.mock.calls[0][0].where.day.in.map((d: Date) => d.getUTCDay());
    expect(removedDays.every((w: number) => w === 0 || w === 6)).toBe(true);
  });
});

describe('folga que gira (todos pegam domingo)', () => {
  const days = Array.from({ length: 120 }, (_, k) => new Date(Date.UTC(2027, 0, 1 + k)).toISOString().slice(0, 10));
  const longestRun = (work: Set<string>) => {
    let best = 0;
    let run = 0;
    for (const d of days) {
      run = work.has(d) ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best;
  };
  it('5x2 e 4x3 espalhados: domingo de folga em até 7 semanas, nunca mais de 6 dias seguidos e as folgas certas por semana', async () => {
    const { autoWorkDays } = await import('./assignment');
    for (const [scale, off] of [['5X2', 2], ['4X3', 3]] as const) {
      for (let index = 0; index < 7; index++) {
        const work = new Set(autoWorkDays(days, scale, index, true));
        const sundaysOff = days.filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0 && !work.has(d));
        expect(sundaysOff.length).toBeGreaterThanOrEqual(2);
        expect(longestRun(work)).toBeLessThanOrEqual(6);
        // Semana de 04/01/2027 (segunda) a 10/01: exatamente as folgas da escala.
        const week = days.slice(3, 10);
        expect(week.filter((d) => !work.has(d)).length).toBe(off);
      }
    }
  });
  it('6x1 não gira: nunca 7 dias seguidos', async () => {
    const { autoWorkDays } = await import('./assignment');
    for (let index = 0; index < 7; index++) expect(longestRun(new Set(autoWorkDays(days, '6X1', index, true)))).toBeLessThanOrEqual(6);
  });
});
