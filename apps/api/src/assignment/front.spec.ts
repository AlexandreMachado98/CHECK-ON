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
