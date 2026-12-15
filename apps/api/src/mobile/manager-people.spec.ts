import { describe, expect, it } from 'vitest';
import { cnhState, vehicleKm } from './manager-people';

describe('Colaboradores e km por veículo no app', () => {
  it('situação da CNH', () => {
    expect(cnhState(null, '2026-12-15')).toBe('SEM_DATA');
    expect(cnhState('2026-12-01', '2026-12-15')).toBe('VENCIDA');
    expect(cnhState('2027-01-10', '2026-12-15')).toBe('VENCE_EM_BREVE');
    expect(cnhState('2027-06-01', '2026-12-15')).toBe('EM_DIA');
  });
  it('km por veículo soma os trechos fechados e lista os motoristas', () => {
    const by = vehicleKm([
      { vehicleId: 'v1', driverName: 'Ana', startKm: 100, endKm: 160 },
      { vehicleId: 'v1', driverName: 'Bia', startKm: 160, endKm: null },
      { vehicleId: 'v2', driverName: 'Ana', startKm: 0, endKm: 40 },
    ]);
    expect(by.get('v1')).toMatchObject({ km: 60, trips: 2 });
    expect([...by.get('v1')!.drivers]).toEqual(['Ana', 'Bia']);
    expect(by.get('v2')?.km).toBe(40);
  });
});
