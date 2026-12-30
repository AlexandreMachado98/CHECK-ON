import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { VehicleService, historyText } from './vehicle.service';

function build(counts: Partial<Record<string, number>> = {}) {
  const count = (k: string) => ({ count: vi.fn().mockResolvedValue(counts[k] ?? 0) });
  const prisma = {
    vehicle: { findUnique: vi.fn().mockResolvedValue({ id: 'v1', plate: 'ABC1D23' }), delete: vi.fn().mockResolvedValue({ id: 'v1' }) },
    checklist: count('inspections'),
    routeLeg: count('trips'),
    fuelRecord: count('fuel'),
    nonConformity: count('ncs'),
    maintenanceRecord: count('maintenance'),
    electromechanicalInspection: count('laudos'),
    drivingFeedback: count('feedback'),
    suggestion: count('suggestions'),
  };
  return { service: new VehicleService(prisma as never), prisma };
}

describe('Excluir veículo', () => {
  it('sem histórico: exclui', async () => {
    const { service, prisma } = build();
    await service.remove('v1');
    expect(prisma.vehicle.delete).toHaveBeenCalledWith({ where: { id: 'v1' } });
  });

  it('com histórico: não exclui e diz o que tem', async () => {
    const { service, prisma } = build({ inspections: 3, fuel: 1 });
    const error = await service.remove('v1').catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.message).toBe('ABC1D23 tem 3 inspeções e 1 abastecimento no histórico. Inative o veículo para manter o histórico, ou exclua antes as inspeções e viagens (se forem de teste).');
    expect(prisma.vehicle.delete).not.toHaveBeenCalled();
  });

  it('texto do histórico', () => {
    const zero = { inspections: 0, trips: 0, fuel: 0, ncs: 0, maintenance: 0, laudos: 0, feedback: 0, suggestions: 0 };
    expect(historyText(zero)).toBe('');
    expect(historyText({ ...zero, trips: 1 })).toBe('1 destino de rota');
    expect(historyText({ ...zero, trips: 2, ncs: 1, suggestions: 4 })).toBe('2 destinos de rota, 1 não conformidade e 4 sugestões de passageiros');
  });
});
