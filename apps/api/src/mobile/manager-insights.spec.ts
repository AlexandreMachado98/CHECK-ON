import { describe, expect, it } from 'vitest';
import { driverPerformance } from './manager-insights';

describe('Desempenho da equipe no app', () => {
  it('soma km, trechos, inspeções e quantas avaliações (sem a média, que fica só no portal); quem rodou mais vem primeiro', () => {
    const rows = driverPerformance({
      drivers: [{ id: 'a', name: 'Ana', avatar: null }, { id: 'b', name: 'Bia', avatar: '🚚' }],
      legs: [{ driverId: 'a', startKm: 100, endKm: 150 }, { driverId: 'b', startKm: 0, endKm: 300 }, { driverId: 'b', startKm: 300, endKm: null }],
      checklists: [{ driverId: 'a', problems: 2 }, { driverId: 'a', problems: 0 }],
      ratings: [{ driverId: 'a', rating: 5 }, { driverId: 'a', rating: 4 }],
    });
    expect(rows.map((r) => r.driver.name)).toEqual(['Bia', 'Ana']);
    expect(rows[0]).toMatchObject({ kmDriven: 300, trips: 2, ratings: 0 });
    expect(rows[1]).toMatchObject({ kmDriven: 50, inspections: 2, inspectionsWithProblems: 1, ratings: 2 });
    expect(rows[1]).not.toHaveProperty('ratingAverage');
  });
});
