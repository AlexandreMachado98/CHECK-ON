/**
 * Escala por cobertura (operação 24 horas, todos os dias, feriado é dia comum).
 *
 * 1. Cada pessoa fixa fica no seu turno e segue a sua escala (4x2, 5x2, 6x2...: sempre 2 folgas ou mais).
 *    A posição do ciclo de cada uma é escolhida para cobrir os dias que ainda faltam no turno
 *    (folgas espalhadas) sem emendar dias demais com o mês anterior.
 * 2. Os buracos que sobram (turno com menos gente do que o pedido) vão para os folguistas, que cobrem o turno de
 *    quem está de folga, respeitando: 2 folgas a cada 7 dias, no máximo 6 dias seguidos, 11 h entre jornadas e
 *    35 h na folga.
 * 3. O que ainda ficar descoberto é furo: a prévia mostra cada um e quantos folguistas a mais resolvem.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Dias seguidos de trabalho no máximo (no 7º precisa de folga). */
export const MAX_STREAK = 6;
/** Dias trabalhados no máximo em qualquer janela de 7 dias (2 folgas por semana, EC 141/2026). */
export const MAX_IN_WEEK = 5;
/** Folguistas a mais que a prévia testa para dizer quantos faltam. */
const MAX_EXTRA_RELIEF = 10;

/** Turno: horário, almoço (opcional) e quantas pessoas precisa por dia. */
export type PlanShift = { key: string; start: string; end: string; need: number; breakStart?: string | null; breakEnd?: string | null };
/** Dia trabalhado; [key]: a vaga (turno da frente) que ele cobre — null = em outra frente, não conta aqui. */
export type Worked = { day: string; start: string; end: string; key?: string | null };
export type PlanPerson = {
  id: string;
  scale: string;
  shiftKey: string;
  /** Horário próprio (sem ele, o do turno). */
  start?: string | null;
  end?: string | null;
  /** Almoço próprio (sem ele, o do turno). */
  breakStart?: string | null;
  breakEnd?: string | null;
  /** Dias trabalhados antes do início (para continuar a sequência). */
  history: Worked[];
  /** Dias travados no período (ajustes feitos à mão): ficam como estão. */
  locked?: Worked[];
};
/** Folguista; com [scale] (ex.: 4X2) segue o ritmo dela: no máximo [on] dias seguidos e [off] de folga entre sequências. */
export type PlanRelief = { id: string; history: Worked[]; locked?: Worked[]; scale?: string | null };
export type PlanEntry = { day: string; driverId: string; shiftKey: string; start: string; end: string; relief: boolean; breakStart?: string | null; breakEnd?: string | null };
export type PlanGap = { day: string; shiftKey: string; missing: number };
export type PlanResult = {
  entries: PlanEntry[];
  gaps: PlanGap[];
  /** Folguistas a mais para não ter furo (0 = cobre tudo; null = nem 10 a mais resolvem). */
  extraReliefNeeded: number | null;
  coverage: Record<string, Record<string, number>>;
};

/** "5X2" -> 5 de trabalho e 2 de folga. Só aceita escalas com 2 folgas ou mais. */
export function parseScale(code: string): { on: number; off: number } | null {
  const m = /^(\d)X(\d)$/.exec((code ?? '').toUpperCase());
  if (!m) return null;
  const on = Number(m[1]);
  const off = Number(m[2]);
  if (on < 1 || on > MAX_STREAK || off < 2 || off > 5) return null;
  return { on, off };
}

const epochDay = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Início e fim da jornada em minutos desde 1970 (fim antes do início = termina no dia seguinte). */
function span(w: Worked): { start: number; end: number } {
  const base = epochDay(w.day) * 1440;
  const start = base + minutes(w.start);
  let end = base + minutes(w.end);
  if (end <= start) end += 1440;
  return { start, end };
}

/**
 * Dia de trabalho no ciclo da escala. Ciclo de 7 dias (5x2, 4x3): a folga anda um dia por semana, para todos
 * passarem pelo domingo. Os outros (4x2, 6x2...) já giram sozinhos pela semana.
 */
export function cycleWorks(day: string, on: number, off: number, index: number): boolean {
  const period = on + off;
  if (period === 7) {
    const week = Math.floor((epochDay(day) + 3) / 7);
    const weekday = (epochDay(day) + 3) % 7; // segunda = 0
    const offStart = (index + week) % 7;
    return !Array.from({ length: off }, (_, k) => (offStart + k) % 7).includes(weekday);
  }
  return (epochDay(day) + index) % period < on;
}

/** Dias seguidos trabalhados terminando em [day] (inclusive), olhando o conjunto [worked]. */
function streakEndingAt(worked: Set<string>, day: string): number {
  let n = 0;
  let d = day;
  while (worked.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** O ciclo [index] fica dentro da lei emendando com o que a pessoa já trabalhou antes do início. */
function fitsHistory(days: string[], on: number, off: number, index: number, history: Set<string>, rest?: { past: Worked[]; start: string; end: string }): boolean {
  const worked = new Set(history);
  for (const d of days.slice(0, 14)) if (cycleWorks(d, on, off, index)) worked.add(d);
  // Descanso na emenda: do fim da última jornada do mês anterior até o primeiro dia novo (11 h; 35 h com folga no meio).
  if (rest?.past.length) {
    const last = [...rest.past].sort((a, b) => (a.day < b.day ? -1 : 1)).at(-1)!;
    const firstDay = days.slice(0, 4).find((d) => cycleWorks(d, on, off, index));
    if (firstDay) {
      const gapDays = Math.round((Date.parse(`${firstDay}T00:00:00Z`) - Date.parse(`${last.day}T00:00:00Z`)) / DAY_MS);
      const hours = (span({ day: firstDay, start: rest.start, end: rest.end }).start - span(last).end) / 60;
      if (hours < (gapDays <= 1 ? 11 : 35)) return false;
    }
  }
  // As folgas da semana já vêm do ciclo (2 ou mais); na emenda com o mês anterior o risco é a sequência passar de 6.
  for (const d of days.slice(0, 14)) if (streakEndingAt(worked, d) > MAX_STREAK) return false;
  return true;
}

/** Quantos dos últimos 14 dias antes do início batem com o ciclo [index] (para continuar o mesmo ritmo). */
function continuity(first: string, on: number, off: number, index: number, history: Set<string>): number {
  if (!history.size) return 0;
  let score = 0;
  for (let k = 1; k <= 14; k++) {
    const d = addDays(first, -k);
    if (cycleWorks(d, on, off, index) === history.has(d)) score++;
  }
  return score;
}

/** Folguista pode pegar o turno no dia: 2 folgas na semana, 6 dias seguidos no máximo, 11 h e 35 h de descanso. */
function reliefCanWork(worked: Map<string, Worked>, day: string, shift: { start: string; end: string }, cycle: { on: number; off: number } | null = null): boolean {
  if (worked.has(day)) return false;
  const days = new Set(worked.keys());
  days.add(day);
  // Sequência e janela de 7 dias que contêm o dia (para trás e para a frente, por causa dos dias travados).
  let streak = 1;
  let first = day;
  for (let d = addDays(day, -1); days.has(d); d = addDays(d, -1)) {
    streak++;
    first = d;
  }
  for (let d = addDays(day, 1); days.has(d); d = addDays(d, 1)) streak++;
  if (streak > (cycle ? cycle.on : MAX_STREAK)) return false;
  if (cycle) {
    // Folga antes da sequência com os dias da escala (ex.: 2 na 4x2).
    for (let k = 1; k <= cycle.off; k++) {
      if (days.has(addDays(first, -k))) return false;
    }
  }
  for (let s = -6; s <= 0; s++) {
    let inWeek = 0;
    for (let k = 0; k < 7; k++) if (days.has(addDays(day, s + k))) inWeek++;
    if (inWeek > MAX_IN_WEEK) return false;
  }
  const mine = span({ day, ...shift });
  // Jornada anterior mais próxima: 11 h se foi no dia de antes, 35 h se teve folga no meio.
  for (let k = 1; k <= 3; k++) {
    const prev = worked.get(addDays(day, -k));
    if (!prev) continue;
    const rest = (mine.start - span(prev).end) / 60;
    if (rest < (k === 1 ? 11 : 35)) return false;
    break;
  }
  for (let k = 1; k <= 3; k++) {
    const next = worked.get(addDays(day, k));
    if (!next) continue;
    const rest = (span(next).start - mine.end) / 60;
    if (rest < (k === 1 ? 11 : 35)) return false;
    break;
  }
  return true;
}

function shiftOf(shifts: PlanShift[], key: string): PlanShift {
  return shifts.find((s) => s.key === key) ?? shifts[0];
}

/** Turno de um dia travado: o que começa no mesmo horário (ou nenhum). */
function lockedShiftKey(shifts: PlanShift[], w: Worked): string | null {
  return shifts.find((s) => s.start === w.start)?.key ?? null;
}

type ReliefState = { id: string; worked: Map<string, Worked>; lastShift: string | null; count: number; locked: Set<string>; cycle: { on: number; off: number } | null };

/** Distribui os furos entre os folguistas, dia a dia. Devolve as escalas deles e o que sobrou descoberto. */
/** Horário do último dia trabalhado antes de [day] (para preferir o folguista que vem do mesmo horário). */
function lastStartBefore(worked: Map<string, Worked>, day: string): string | null {
  for (let k = 1; k <= 3; k++) {
    const w = worked.get(addDays(day, -k));
    if (w) return w.start;
  }
  return null;
}

/**
 * Distribui os furos entre os folguistas. O furo de uma vaga costuma vir em bloco (as 2 folgas seguidas de alguém):
 * o folguista pega o bloco inteiro na mesma frente e turno. Escolha: quem consegue o bloco todo, depois quem vem do
 * mesmo horário (sem esbarrar no descanso de 11 h), depois quem trabalhou menos. O que ninguém pode pegar é furo.
 */
function fillWithRelief(days: string[], shifts: PlanShift[], coverage: Record<string, Record<string, number>>, reliefs: ReliefState[]) {
  const entries: PlanEntry[] = [];
  const gaps: PlanGap[] = [];
  const missingAt = (day: string, shift: PlanShift) => shift.need - (coverage[day]?.[shift.key] ?? 0);
  const assign = (r: ReliefState, day: string, shift: PlanShift) => {
    r.worked.set(day, { day, start: shift.start, end: shift.end });
    r.lastShift = shift.key;
    r.count++;
    entries.push({ day, driverId: r.id, shiftKey: shift.key, start: shift.start, end: shift.end, relief: true, breakStart: shift.breakStart ?? null, breakEnd: shift.breakEnd ?? null });
    coverage[day][shift.key] = (coverage[day][shift.key] ?? 0) + 1;
  };
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    for (const shift of shifts) {
      while (missingAt(day, shift) > 0) {
        // Bloco: dias seguidos a partir de hoje em que esta vaga também falta (até 4).
        const block = [day];
        for (let k = i + 1; k < days.length && block.length < 4 && missingAt(days[k], shift) > 0; k++) block.push(days[k]);
        // Quantos dias do bloco cada folguista consegue pegar em sequência (simulando, sem gravar).
        const reach = (r: ReliefState) => {
          const trial = new Map(r.worked);
          let n = 0;
          for (const d of block) {
            if (!reliefCanWork(trial, d, shift, r.cycle)) break;
            trial.set(d, { day: d, start: shift.start, end: shift.end });
            n++;
          }
          return n;
        };
        const ranked = reliefs
          .map((r) => ({ r, n: reach(r), same: lastStartBefore(r.worked, day) === shift.start }))
          .filter((x) => x.n > 0)
          .sort((a, b) => b.n - a.n || Number(b.same) - Number(a.same) || a.r.count - b.r.count);
        const pick = ranked[0];
        if (!pick) break;
        for (const d of block.slice(0, pick.n)) assign(pick.r, d, shift);
      }
      const left = missingAt(day, shift);
      if (left > 0) gaps.push({ day, shiftKey: shift.key, missing: left });
    }
  }
  return { entries, gaps };
}

function reliefStates(reliefs: PlanRelief[]): ReliefState[] {
  return reliefs.map((r) => {
    const worked = new Map<string, Worked>();
    for (const w of r.history) worked.set(w.day, w);
    for (const w of r.locked ?? []) worked.set(w.day, w);
    return { id: r.id, worked, lastShift: null, count: 0, locked: new Set((r.locked ?? []).map((w) => w.day)), cycle: r.scale ? parseScale(r.scale) : null };
  });
}

export function planCoverage(input: { days: string[]; shifts: PlanShift[]; people: PlanPerson[]; reliefs: PlanRelief[] }): PlanResult {
  const { days, shifts } = input;
  const coverage: Record<string, Record<string, number>> = {};
  for (const d of days) coverage[d] = Object.fromEntries(shifts.map((s) => [s.key, 0]));
  const count = (w: Worked, key: string | null) => {
    if (key && coverage[w.day]) coverage[w.day][key] = (coverage[w.day][key] ?? 0) + 1;
  };
  // Dias travados (de todos) já contam na cobertura.
  for (const p of [...input.people, ...input.reliefs]) for (const w of p.locked ?? []) count(w, w.key !== undefined ? w.key : lockedShiftKey(shifts, w));

  const entries: PlanEntry[] = [];
  // Folgas já marcadas por dia (de todos os turnos): um folguista só cobre um turno por dia, então as folgas de
  // turnos diferentes também são espalhadas.
  const absent: Record<string, number> = Object.fromEntries(days.map((d) => [d, 0]));
  // Pessoas fixas, turno por turno: cada uma escolhe a posição do ciclo que cobre mais dias ainda vazios.
  for (const shift of shifts) {
    const group = input.people.filter((p) => shiftOf(shifts, p.shiftKey).key === shift.key);
    for (const p of group) {
      const cycle = parseScale(p.scale) ?? { on: 5, off: 2 };
      const period = cycle.on + cycle.off;
      const history = new Set(p.history.map((w) => w.day));
      const locked = new Set((p.locked ?? []).map((w) => w.day));
      let best = 0;
      let bestScore = -Infinity;
      for (let index = 0; index < period; index++) {
        const legal = fitsHistory(days, cycle.on, cycle.off, index, history, { past: p.history, start: p.start || shift.start, end: p.end || shift.end });
        let gain = 0;
        for (const d of days) {
          if (locked.has(d)) continue;
          if (!cycleWorks(d, cycle.on, cycle.off, index)) gain -= 3 * absent[d];
          else gain += coverage[d][shift.key] < shift.need ? 10 : -10;
        }
        const score = (legal ? 0 : -100_000) + gain + continuity(days[0], cycle.on, cycle.off, index, history);
        if (score > bestScore) {
          best = index;
          bestScore = score;
        }
      }
      const start = p.start || shift.start;
      const end = p.end || shift.end;
      for (const d of days) {
        if (locked.has(d)) continue;
        if (!cycleWorks(d, cycle.on, cycle.off, best)) {
          absent[d]++;
          continue;
        }
        entries.push({ day: d, driverId: p.id, shiftKey: shift.key, start, end, relief: false, breakStart: p.breakStart ?? shift.breakStart ?? null, breakEnd: p.breakEnd ?? shift.breakEnd ?? null });
        coverage[d][shift.key]++;
      }
    }
  }

  // Folguistas nos buracos. Antes, guarda a cobertura só das fixas para testar folguistas a mais.
  const fixedCoverage = JSON.parse(JSON.stringify(coverage)) as typeof coverage;
  const relief = fillWithRelief(days, shifts, coverage, reliefStates(input.reliefs));
  entries.push(...relief.entries);

  let extraReliefNeeded: number | null = 0;
  if (relief.gaps.length) {
    extraReliefNeeded = null;
    for (let extra = 1; extra <= MAX_EXTRA_RELIEF; extra++) {
      const virtual = Array.from({ length: extra }, (_, i) => ({ id: `extra-${i}`, history: [] as Worked[] }));
      const trial = fillWithRelief(days, shifts, JSON.parse(JSON.stringify(fixedCoverage)), reliefStates([...input.reliefs, ...virtual]));
      if (!trial.gaps.length) {
        extraReliefNeeded = extra;
        break;
      }
    }
  }
  return { entries, gaps: relief.gaps, extraReliefNeeded, coverage };
}
