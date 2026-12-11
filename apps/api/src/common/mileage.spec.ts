import { describe, expect, it } from 'vitest';
import { MAX_MILEAGE_JUMP, plausibleMileage, raiseMileageWhere } from './mileage';
import { legProblem } from '../route/route-rules';

describe('km do veículo', () => {
  it('salto absurdo (um zero a mais) não vira o km do veículo', () => {
    expect(plausibleMileage(10_500, 11_200)).toBe(true);
    expect(plausibleMileage(10_500, 105_000)).toBe(false);
    expect(plausibleMileage(0, 105_000)).toBe(true); // veículo sem km ainda
    expect(raiseMileageWhere('v', 20_000)).toEqual({ id: 'v', mileage: { lt: 20_000 }, OR: [{ mileage: 0 }, { mileage: { gte: 20_000 - MAX_MILEAGE_JUMP } }] });
  });

  it('trecho de rota com mais de 2.000 km é recusado', () => {
    const at = new Date('2026-12-10T10:00:00Z');
    const leg = { kind: 'IDA', destinationName: 'Pátio', originName: null, startKm: 10_000, endKm: 12_500, startedAt: at, endedAt: new Date('2026-12-10T12:00:00Z') };
    expect(legProblem(leg, new Date('2026-12-11T00:00:00Z'))).toContain('Mais de 2.000 km');
    expect(legProblem({ ...leg, endKm: 10_400 }, new Date('2026-12-11T00:00:00Z'))).toBeNull();
  });
});
