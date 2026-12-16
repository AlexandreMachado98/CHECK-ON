import { describe, expect, it } from 'vitest';
import { addDays, cycleWorks, parseScale, planCoverage, sundayDebtOf, type PlanEntry, type PlanShift } from './coverage-plan';
import { checkSchedule, scaleRhythmIssues, sundayStreakIssues } from './labor-rules';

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

  it('folguista com escala 4x2 cadastrada: no máximo 4 dias seguidos e 2 de folga entre sequências', () => {
    const days = month('2027-07-01', 31);
    const out = planCoverage({
      days,
      shifts: [DAY, NIGHT],
      people: [person('a1', '4X2', 'A'), person('b1', '4X2', 'B')],
      reliefs: [{ id: 'f1', history: [], scale: '4X2' }, { id: 'f2', history: [], scale: '4X2' }],
    });
    const issues = scaleRhythmIssues('4X2', out.entries.filter((e) => e.driverId === 'f1').map((e) => e.day), days[0], days[days.length - 1]);
    expect(issues).toEqual([]);
    expect(limits(out.entries, 'f1').maxStreak).toBeLessThanOrEqual(4);
  });
});

describe('Folguista circulando entre frentes', () => {
  it('2 frentes com 3 turnos: os folguistas cobrem as folgas das duas, sem furo e dentro da lei', () => {
    const days = month('2027-08-01', 31);
    const turnos = [['A', '06:00', '14:00'], ['B', '14:00', '22:00'], ['C', '22:00', '06:00']] as const;
    const shifts = ['solo', 'colheita'].flatMap((f) => turnos.map(([k, start, end]) => ({ key: `${f}|${k}`, start, end, need: 1 })));
    const people = shifts.map((s, i) => person(`p${i}`, '5X2', s.key));
    const reliefs = ['f1', 'f2', 'f3'].map((id) => ({ id, history: [] }));
    const out = planCoverage({ days, shifts, people, reliefs });
    expect(out.gaps).toEqual([]);
    for (const d of days) for (const s of shifts) expect(out.coverage[d][s.key]).toBeGreaterThanOrEqual(1);
    // Algum folguista trabalhou nas duas frentes.
    const fronts = (id: string) => new Set(out.entries.filter((e) => e.driverId === id).map((e) => e.shiftKey.split('|')[0]));
    expect(['f1', 'f2', 'f3'].some((id) => fronts(id).size === 2)).toBe(true);
    for (const id of ['f1', 'f2', 'f3']) {
      expect(limits(out.entries, id).maxStreak).toBeLessThanOrEqual(6);
      const sched = out.entries.filter((e) => e.driverId === id).map((e) => ({ day: e.day, start: e.start, end: e.end }));
      const errors = checkSchedule(sched as never, days[0], days[days.length - 1]).filter((i: { severity: string; code: string }) => i.severity === 'ERRO' && ['INTERJORNADA', 'DSR_35H', 'SEM_FOLGA_7_DIAS'].includes(i.code));
      expect(errors).toEqual([]);
    }
  });

  it('dia em outra frente (travado, sem vaga) não conta na cobertura e deixa o folguista ocupado', () => {
    const days = month('2027-09-01', 3);
    const out = planCoverage({
      days,
      shifts: [{ key: 'solo|A', start: '06:00', end: '14:00', need: 1 }],
      people: [],
      reliefs: [{ id: 'f1', history: [], locked: [{ day: '2027-09-02', start: '06:00', end: '14:00', key: null }] }],
    });
    expect(out.coverage['2027-09-02']['solo|A']).toBe(0);
    expect(out.entries.some((e) => e.day === '2027-09-02')).toBe(false);
  });
});

describe('Folguista emendando coberturas', () => {
  it('caso real: 4x2 03:20–11:20 + 4x2 14:00–22:00 e 1 folguista fecham o mês sem furo', () => {
    const days = month('2026-12-01', 31);
    const shifts = [
      { key: 'f|03:20-11:20', start: '03:20', end: '11:20', need: 1 },
      { key: 'f|14:00-22:00', start: '14:00', end: '22:00', need: 1 },
    ];
    const out = planCoverage({
      days,
      shifts,
      people: [person('caticiane', '4X2', 'f|03:20-11:20'), person('elida', '4X2', 'f|14:00-22:00')],
      reliefs: [{ id: 'sebastiao', history: [] }],
    });
    expect(out.gaps).toEqual([]);
    const sched = out.entries.filter((e) => e.driverId === 'sebastiao').map((e) => ({ day: e.day, start: e.start, end: e.end }));
    const errors = checkSchedule(sched as never, days[0], days[days.length - 1]).filter((i: { severity: string }) => i.severity === 'ERRO');
    expect(errors).toEqual([]);
  });
});

describe('Folga no domingo', () => {
  it('conta os domingos seguidos trabalhados antes do mês (para quem não é novo)', () => {
    const worked = new Set(month('2026-11-01', 30).filter((d) => d !== '2026-11-08'));
    expect(sundayDebtOf(worked, '2026-12-01')).toBe(3); // 15, 22 e 29/11 trabalhados; 08/11 de folga
    expect(sundayDebtOf(new Set(), '2026-12-01')).toBe(0);
  });
  it('quem está devendo domingo folga no primeiro domingo do mês, se não abrir furo', () => {
    const days = month('2026-12-01', 31);
    const out = planCoverage({ days, shifts: [{ ...DAY, need: 1 }], people: [{ ...person('a1', '5X2', 'A'), sundayDebt: 6 }], reliefs: [] });
    expect(out.entries.some((e) => e.day === '2026-12-06')).toBe(false);
  });
  it('alerta com 7 domingos seguidos sem folga', () => {
    const worked = month('2026-10-01', 92);
    expect(sundayStreakIssues(worked, '2026-12-01', '2026-12-31').map((i) => i.code)).toEqual(['DOMINGO_7_SEMANAS']);
    expect(sundayStreakIssues(month('2026-12-01', 31), '2026-12-01', '2026-12-31')).toEqual([]);
  });
});

describe('Ritmo fora da escala cadastrada', () => {
  const days = month('2027-01-01', 31);
  it('4x2 trabalhando 5 seguidos ou com 1 folga só: alerta', () => {
    const worked = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-10', '2027-01-11'];
    const out = scaleRhythmIssues('4X2', worked, days[0], days[30]);
    expect(out.map((i) => i.message)).toEqual([
      '04/01 a 08/01: 5 dias seguidos de trabalho (escala 4x2: 4).',
      'Folga de 09/01: só 1 dia (escala 4x2: 2).',
    ]);
  });
  it('4x2 certinho: sem alerta', () => {
    const worked = days.filter((_, i) => i % 6 < 4);
    expect(scaleRhythmIssues('4X2', worked, days[0], days[30])).toEqual([]);
  });
  it('5x2: alerta só quando uma semana inteira tem mais de 5 dias', () => {
    const week = month('2027-01-04', 7); // segunda a domingo
    expect(scaleRhythmIssues('5X2', week.slice(0, 6), days[0], days[30])).toHaveLength(1);
    expect(scaleRhythmIssues('5X2', week.slice(0, 5), days[0], days[30])).toEqual([]);
  });
  it('sem escala cadastrada ou escala desconhecida: não confere', () => {
    expect(scaleRhythmIssues(null, days, days[0], days[30])).toEqual([]);
    expect(scaleRhythmIssues('12X36', days, days[0], days[30])).toEqual([]);
  });
});
