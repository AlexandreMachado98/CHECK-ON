import { describe, expect, it, vi } from 'vitest';
import { ManagerFleetService } from './manager-fleet';

describe('Frota no app do gestor', () => {
  it('bloqueados primeiro, com NCs, quem está rodando e a última inspeção', async () => {
    const v = (id: string, status: string) => ({ id, plate: id.toUpperCase(), prefix: null, brand: null, model: null, status, mileage: 1000, fleet: { name: 'F' } });
    const prisma = {
      vehicle: { findMany: vi.fn().mockResolvedValue([v('a', 'LIBERADO'), v('b', 'BLOQUEADO'), v('c', 'ATENCAO')]) },
      nonConformity: { groupBy: vi.fn().mockResolvedValue([{ vehicleId: 'b', severity: 'CRITICAL', _count: { _all: 2 } }, { vehicleId: 'b', severity: 'LOW', _count: { _all: 1 } }]) },
      routeLeg: { findMany: vi.fn().mockResolvedValue([{ vehicleId: 'a', startedAt: new Date('2026-12-15T11:00:00Z'), driver: { name: 'Ana' } }]) },
      checklist: { findMany: vi.fn().mockResolvedValue([{ vehicleId: 'a', completedAt: new Date('2026-12-15T10:00:00Z'), driver: { name: 'Ana' } }]) },
    };
    const out = await new ManagerFleetService(prisma as never).fleet();
    expect(out.items.map((i) => i.id)).toEqual(['b', 'c', 'a']);
    expect(out.items[0].ncs).toEqual({ total: 3, critical: 2 });
    expect(out.items[2].inUseBy?.driver).toBe('Ana');
    expect(out.items[2].lastInspection?.day).toBe('2026-12-15');
  });
});
