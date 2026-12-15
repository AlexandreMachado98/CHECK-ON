import { describe, expect, it } from 'vitest';
import { addDays, cycleWorks, parseScale, planCoverage, type PlanEntry, type PlanShift } from './coverage-plan';
import { checkSchedule } from './labor-rules';

const month = (first: string, n: number) => Array.from({ length: n }, (_, i) => addDays(first, i));
const DAY: PlanShift = { key: 'A', start: '06:00', end: '18:00', need: 1 };
const NIGHT: PlanShift = { key: 'B', start: '18:00', end: '06:00', need: 1 };
const person = (id: string, scale: string, shiftKey: string) => ({ id, scale, shiftKey, history: [] });

/** Dias seguidos de trabalho e trabalho por janela de 7 dias de uma pessoa. */
function limits(entries: PlanEntry[], id: string) {
  const worked = new Set(entries.filter((e) => e.driverId === id).map((e) => e.day));
  const days = [...worked].sort();
  let maxStreak = 0;
  let maxWeek = 0;
  for (const d of days) {
    let s = 0;
    for (let x = d; worked.has(x); x = addDays(x, -1)) s++;
    maxStreak = Math.max(maxStreak, s);
    let w = 0;
    for (let k = 0; k < 7; k++) if (worked.has(addDays(d, -k))) w++;
    maxWeek = Math.max(maxWeek, w);
  }
  return { maxStreak, maxWeek, count: worked.size };
}

describe('Escala por cobertura', () => {
  it('aceita só escalas com 2 folgas ou mais', () => {
    expect(parseScale('5X2')).toEqual({ on: 5, off: 2 });
    expect(parseScale('6x2')).toEqual({ on: 6, off: 2 });
    expect(parseScale('6X1')).toBeNull();
    expect(parseScale('12X36')).toBeNull();
  });

  it('5x2: a folga anda pela semana, todos passam pelo domingo e nunca mais de 6 dias seguidos', () => {
    const days = month('2027-01-04', 49); // 7 semanas
    for (let index = 0; index < 7; index++) {
      const sundaysOff = days.filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0 && !cycleWorks(d, 5, 2, index));
      expect(sundaysOff.length).toBe(2);
      let streak = 0;
      for (const d of days) {
        streak = cycleWorks(d, 5, 2, index) ? streak + 1 : 0;
        expect(streak).toBeLessThanOrEqual(6);
      }
    }
  });

  it('24 h com folguista: 2 turnos de 1 pessoa, 4x2 por turno + 1 folguista cobre o mês sem furo', () => {
    const days = month('2027-01-01', 31);
    const out = planCoverage({
      days,
      shifts: [DAY, NIGHT],
      people: [person('a1', '4X2', 'A'), person('a2', '4X2', 'A'), person('b1', '4X2', 'B'), person('b2', '4X2', 'B')],
      reliefs: [{ id: 'f1', history: [] }],
    });
    expect(out.gaps).toEqual([]);
    expect(out.extraReliefNeeded).toBe(0);
    for (const d of days) {
      expect(out.coverage[d].A).toBeGreaterThanOrEqual(1);
      expect(out.coverage[d].B).toBeGreaterThanOrEqual(1);
    }
  });

  it('folguista cobre o turno de quem folga e respeita 2 folgas por semana, 6 dias seguidos e descanso', () => {
    const days = month('2027-02-01', 28);
    const out = planCoverage({
      days,
      shifts: [DAY, NIGHT],
      people: [person('a1', '5X2', 'A'), person('b1', '5X2', 'B')],
      reliefs: [{ id: 'f1', history: [] }, { id: 'f2', history: [] }],
    });
    for (const id of ['f1', 'f2']) {
      const l = limits(out.entries, id);
      expect(l.maxStreak).toBeLessThanOrEqual(6);
      expect(l.maxWeek).toBeLessThanOrEqual(5);
      const sched = out.entries.filter((e) => e.driverId === id).map((e) => ({ day: e.day, start: e.start, end: e.end }));
      const errors = checkSchedule(sched as never, days[0], days[days.length - 1]).filter((i: { severity: string; code: string }) => i.severity === 'ERRO' && ['INTERJORNADA', 'DSR_35H', 'SEM_FOLGA_7_DIAS'].includes(i.code));
      expect(errors).toEqual([]);
    }
    // Cada folga das fixas virou dia do folguista no mesmo turno.
    for (const e of out.entries.filter((x) => x.relief)) {
      const fixed = e.shiftKey === 'A' ? 'a1' : 'b1';
      expect(out.entries.some((x) => x.driverId === fixed && x.day === e.day)).toBe(false);
    }
  });

  it('sem folguista suficiente: mostra os furos e quantos folguistas a mais resolvem', () => {
    const days = month('2027-03-01', 31);
    const out = planCoverage({ days, shifts: [DAY, NIGHT], people: [person('a1', '5X2', 'A'), person('b1', '5X2', 'B')], reliefs: [] });
    expect(out.gaps.length).toBeGreaterThan(0);
    expect(out.extraReliefNeeded).toBeGreaterThanOrEqual(1);
  });

  it('folgas espalhadas: duas pessoas no mesmo turno não folgam no mesmo dia quando dá para evitar', () => {
    const days = month('2027-04-01', 30);
    const out = planCoverage({ days, shifts: [{ ...DAY, need: 1 }], people: [person('a1', '4X2', 'A'), person('a2', '4X2', 'A')], reliefs: [] });
    expect(out.gaps).toEqual([]);
  });

  it('dia travado (ajuste à mão) fica como está e conta na cobertura', () => {
    const days = month('2027-05-01', 10);
    const out = planCoverage({
      days,
      shifts: [DAY],
      people: [{ ...person('a1', '5X2', 'A'), locked: [{ day: '2027-05-03', start: '06:00', end: '18:00' }] }],
      reliefs: [],
    });
    expect(out.entries.some((e) => e.driverId === 'a1' && e.day === '2027-05-03')).toBe(false);
    expect(out.coverage['2027-05-03'].A).toBeGreaterThanOrEqual(1);
  });

  it('continua o mês anterior sem passar de 6 dias seguidos', () => {
    const history = month('2027-05-26', 6).map((day) => ({ day, start: '06:00', end: '18:00' }));
    const out = planCoverage({ days: month('2027-06-01', 30), shifts: [DAY], people: [{ ...person('a1', '5X2', 'A'), history }], reliefs: [] });
    const first = out.entries.filter((e) => e.driverId === 'a1').map((e) => e.day).sort()[0];
    expect(first > '2027-06-01').toBe(true);
  });
});
