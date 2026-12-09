import { describe, expect, it } from 'vitest';
import { planRelief, postFor, type Station } from './relief';

const days = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const post = (start: string): Station => ({ start, end: '11:20', vehicleId: 'v1', workFrontId: null, destinationName: null });
/** Trabalha todos os dias, menos os de [off]. */
const worker = (off: number[], start = '03:00') => new Map(days.filter((_, i) => !off.includes(i + 1)).map((d) => [d, post(start)]));

describe('folguista', () => {
  it('cobre a folga de cada motorista do grupo com o posto dele', () => {
    const plan = planRelief(days, [
      { id: 'a', name: 'BETO', days: worker([6, 12]) },
      { id: 'b', name: 'GRAZI', days: worker([3, 9], '05:00') },
    ], new Set());
    expect(plan[5].cover?.name).toBe('BETO');
    expect(plan[5].post?.start).toBe('03:00');
    expect(plan[2].cover?.name).toBe('GRAZI');
    expect(plan[2].post?.start).toBe('05:00');
    // Dia em que ninguém do grupo folga: folga do folguista.
    expect(plan[0].cover).toBeNull();
    expect(plan[0].uncovered).toEqual([]);
  });

  it('duas folgas no mesmo dia: cobre uma e avisa a outra', () => {
    const plan = planRelief(days, [
      { id: 'a', name: 'BETO', days: worker([4]) },
      { id: 'b', name: 'GRAZI', days: worker([4]) },
    ], new Set());
    expect(plan[3].cover?.name).toBe('BETO');
    expect(plan[3].uncovered.map((u) => u.name)).toEqual(['GRAZI']);
  });

  it('não mexe no dia que o folguista já tem na escala', () => {
    const plan = planRelief(days, [{ id: 'a', name: 'BETO', days: worker([4]) }], new Set(['2026-12-04']));
    expect(plan[3].existing).toBe(true);
    expect(plan[3].cover).toBeNull();
    expect(plan[3].uncovered.map((u) => u.name)).toEqual(['BETO']);
  });

  it('motorista sem escala no mês não entra (férias, afastado)', () => {
    const plan = planRelief(days, [{ id: 'a', name: 'BETO', days: new Map() }], new Set());
    expect(plan.every((d) => !d.cover && !d.uncovered.length)).toBe(true);
  });

  it('posto vem do dia de trabalho mais perto', () => {
    expect(postFor(days, worker([1, 2]), '2026-12-01')?.start).toBe('03:00');
  });
});
