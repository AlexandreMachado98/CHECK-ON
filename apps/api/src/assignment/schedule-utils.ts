/** Regras puras da escala: dias, ciclos das escalas, conferência das mudanças (sem banco). */
import { BadRequestException } from '@nestjs/common';
import { checkSchedule, type Issue, type ScheduleDay } from './labor-rules';
import type { PrismaService } from '../prisma/prisma.service';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Minutos de um turno no dia (o que vira a meia-noite vai até 24h). Sem horário: o dia todo. */
export function shiftWindow(start: string | null, end: string | null): [number, number] {
  if (!start || !end) return [0, 24 * 60];
  const s = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const e = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  return [s, e <= s ? 24 * 60 : e];
}

/** Dois turnos no mesmo dia se cruzam? (07–19 e 19–07 não se cruzam: o veículo troca de motorista.) */
export function shiftsOverlap(a: { start: string | null; end: string | null }, b: { start: string | null; end: string | null }): boolean {
  const [as, ae] = shiftWindow(a.start, a.end);
  const [bs, be] = shiftWindow(b.start, b.end);
  return as < be && bs < ae;
}

/** Legenda gravada (JSON sigla -> descrição) em lista, na ordem em que foi salva. */
/** Siglas fixas da escala: F (folga) e T (trabalho; T1, T2... pelo horário do turno). A empresa só muda a descrição delas. */
export const FIXED_CODES = ['F', 'T'];
/** Siglas antigas do dia de trabalho (hoje é sempre T): não podem virar sigla da empresa. */
export const RETIRED_CODES = ['D', 'N', 'DN'];
/** Sigla de turno (T1, T2...): nome do horário na legenda de turnos. */
export const isShiftCode = (code: string) => /^T\d+$/.test(code);
/** Ausência (férias, atestado...: o dia não tem trabalho) ou trabalho (treinamento, integração...: dia de trabalho com outra sigla). */
export const LEGEND_KINDS = ['AUSENCIA', 'TRABALHO'] as const;
export type LegendKind = (typeof LEGEND_KINDS)[number];
/** Cores que a empresa escolhe para as próprias siglas (o portal desenha cada uma). */
export const LEGEND_COLORS = ['azul', 'roxo', 'rosa', 'vermelho', 'laranja', 'amarelo', 'verde', 'cinza'] as const;
export type LegendColor = (typeof LEGEND_COLORS)[number];

export interface LegendItem {
  code: string;
  label: string;
  /** Só nas siglas da empresa (nas fixas e nos turnos fica vazio). */
  kind: LegendKind | null;
  color: LegendColor | null;
  /**
   * Só nas siglas fixas (F, T) e nos turnos (T1, T2...): a sigla que a empresa quer ver no lugar (ex.: F vira FG, T1
   * vira M). Por dentro a escala continua com F, T e T1; só a tela, a impressão e o app mostram a sigla escolhida.
   */
  alias: string | null;
}

/** Sigla mostrada para [code]: a escolhida pela empresa (F, T e turnos) ou a própria. */
export function shownCode(legend: LegendItem[], code: string): string {
  return legend.find((i) => i.code === code)?.alias ?? code;
}

/**
 * Siglas de turno do mês como o portal numera: um horário só no mês fica T; mais de um, T1, T2... pela ordem do
 * horário (início-fim).
 */
export function shiftCodeMap(times: { start: string | null; end: string | null }[]): Map<string, string> {
  const keys = [...new Set(times.filter((t) => t.start && t.end).map((t) => `${t.start}-${t.end}`))].sort((a, b) => a.localeCompare(b));
  return new Map(keys.map((key, i) => [key, keys.length > 1 ? `T${i + 1}` : 'T']));
}

/** Sigla da empresa (não é F, T, turno nem sigla antiga). */
export const isCustomCode = (code: string) => !FIXED_CODES.includes(code) && !RETIRED_CODES.includes(code) && !isShiftCode(code);

/**
 * Legenda gravada na empresa. Formato antigo: { sigla: "descrição" } (as siglas da empresa viram ausência, em cinza).
 * Formato novo: { sigla: { label, kind, color } }.
 */
export function legendItems(value: unknown): LegendItem[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const out: LegendItem[] = [];
  for (const [code, raw] of Object.entries(value as Record<string, unknown>)) {
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const label = typeof raw === 'string' ? raw : typeof obj?.label === 'string' ? obj.label : '';
    if (!label.trim()) continue;
    const custom = isCustomCode(code);
    const kind = custom ? (LEGEND_KINDS.includes(obj?.kind as LegendKind) ? (obj!.kind as LegendKind) : 'AUSENCIA') : null;
    const color = custom ? (LEGEND_COLORS.includes(obj?.color as LegendColor) ? (obj!.color as LegendColor) : 'cinza') : null;
    const alias = !custom && typeof obj?.alias === 'string' && /^[A-Z0-9]{1,8}$/.test(obj.alias) && obj.alias !== code ? obj.alias : null;
    out.push({ code, label: String(label), kind, color, alias });
  }
  return out;
}

/** Ciclo de cada escala em dias (5X1 = 5 de trabalho + 1 de folga = 6). 5X2, 4X3 e 6X1 seguem a semana. */
export const SCALE_PERIOD: Record<string, number> = { '5X2': 7, '4X3': 7, '6X1': 7, '4X2': 6, '5X1': 6, '6X2': 8, '12X36': 2, '1X1': 2 };

export type PatternDay = { start: string | null; end: string | null; vehicleId: string | null; workFrontId: string | null; destinationName: string | null } | null;

export const sameDay = (a: PatternDay, b: PatternDay) => (!a && !b) || (!!a && !!b && a.start === b.start && a.end === b.end);

/**
 * Menor ciclo (2 a 14 dias) que repete o mês anterior: cada dia igual ao de [p] dias antes (trabalho ou folga, e o
 * mesmo turno). Conferido nas últimas quatro semanas; sem ciclo claro, devolve null. Dias em [unknown] (ausência
 * marcada: férias, atestado...) não contam: não são folga da escala, só não dá para saber o que seriam.
 */
export function detectPeriod(days: string[], byDay: Map<string, PatternDay>, unknown: Set<string> = new Set()): number | null {
  const tail = days.slice(-28);
  if (!tail.some((d) => byDay.get(d))) return null;
  for (let p = 2; p <= 14; p++) {
    let checked = 0;
    let ok = true;
    for (let i = p; i < tail.length; i++) {
      if (unknown.has(tail[i]) || unknown.has(tail[i - p])) continue;
      checked++;
      if (!sameDay(byDay.get(tail[i]) ?? null, byDay.get(tail[i - p]) ?? null)) {
        ok = false;
        break;
      }
    }
    if (ok && checked >= p) return p;
  }
  return null;
}

/** Dia do mês anterior que o dia [day] repete, seguindo o ciclo de [period] dias a partir do último dia [last]. */
export function sourceDay(day: string, last: string, period: number): string {
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / DAY_MS);
  const back = Math.ceil(diff / period) * period;
  return new Date(Date.parse(`${day}T00:00:00Z`) - back * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Como [sourceDay], mas pulando os dias de ausência ([unknown]): volta um ciclo de cada vez até achar um dia que diz se
 * era trabalho ou folga. Antes de [first] (sem dados), devolve null.
 */
export function knownSourceDay(day: string, last: string, period: number, unknown: Set<string>, first: string): string | null {
  let source = sourceDay(day, last, period);
  while (unknown.has(source)) source = new Date(Date.parse(`${source}T00:00:00Z`) - period * DAY_MS).toISOString().slice(0, 10);
  return source >= first ? source : null;
}

/** O que uma cópia da escala cobre: ao restaurar, isto é apagado e as linhas da cópia voltam. */
export type SnapshotScope = { from: string; to: string; driverIds: string[]; workFrontId?: string | null };

/** Cópias guardadas por mês (as mais antigas saem). */
export const MAX_SNAPSHOTS = 20;

/** Dias de trabalho e de folga de cada escala no ciclo. Semanais (5X2, 4X3, 6X1) seguem os dias da semana. */
export const CYCLES: Record<string, { on: number; off: number; weekly: boolean }> = {
  '5X2': { on: 5, off: 2, weekly: true },
  '4X3': { on: 4, off: 3, weekly: true },
  '6X1': { on: 6, off: 1, weekly: true },
  '4X2': { on: 4, off: 2, weekly: false },
  '5X1': { on: 5, off: 1, weekly: false },
  '6X2': { on: 6, off: 2, weekly: false },
  '12X36': { on: 1, off: 1, weekly: false },
  '1X1': { on: 1, off: 1, weekly: false },
};

/**
 * Dias de trabalho de uma escala no mês. [index]: posição do motorista no grupo da mesma escala, para espalhar as
 * folgas (nem todos folgam no mesmo dia). Semanais com [spread] = false folgam no fim de semana (sábado e domingo
 * no 5X2; sexta a domingo no 4X3; domingo no 6X1).
 */
export function autoWorkDays(days: string[], scale: string, index: number, spread: boolean): string[] {
  return days.filter((d) => isAutoWorkDay(d, scale, index, spread));
}

/** Semana corrida desde 1970, começando na segunda (o rodízio da folga continua de um mês para o outro). */
export function isoWeekNumber(day: string): number {
  return Math.floor((Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS) + 3) / 7);
}

/** O dia é de trabalho no padrão da escala (mesma regra de [autoWorkDays], dia a dia). */
export function isAutoWorkDay(day: string, scale: string, index: number, spread: boolean): boolean {
  const c = CYCLES[scale] ?? CYCLES['5X2'];
  if (c.weekly) {
    // Dias da semana contados a partir da segunda (segunda = 0 ... domingo = 6). Folgas seguidas: no fim de
    // semana ou, espalhadas, começando num dia diferente para cada motorista. Espalhadas com 2 ou mais folgas
    // (5x2, 4x3), a folga anda um dia por semana: todos passam pelo domingo e nunca mais de 6 dias seguidos de
    // trabalho. No 6x1 não gira (com uma folga só, andar um dia daria 7 dias seguidos).
    const rotate = spread && c.off >= 2 ? isoWeekNumber(day) : 0;
    const offStart = spread ? (index + rotate) % 7 : 7 - c.off;
    const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
    return !Array.from({ length: c.off }, (_, k) => (offStart + k) % 7).includes(weekday);
  }
  // Contado a partir de uma data fixa: o ciclo continua de um mês para o outro (o 1x1 que trabalhou no dia 31 folga
  // no dia 1), em vez de recomeçar todo mês.
  const period = c.on + c.off;
  return (Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS) + index) % period < c.on;
}

/**
 * Posição do ciclo que continua o que a pessoa já vinha fazendo: compara os últimos dias antes do mês ([history],
 * dias trabalhados) com cada posição possível e fica com a que mais combina. Sem histórico, usa [preferred]
 * (a ordem na lista, para espalhar as folgas). Assim a escala gerada emenda com o mês anterior sem estourar
 * a sequência de dias seguidos de trabalho.
 */
export function continuingIndex(scale: string, spread: boolean, window: string[], history: Set<string>, preferred: number): number {
  const c = CYCLES[scale] ?? CYCLES['5X2'];
  if (c.weekly && !spread) return preferred;
  if (!window.some((d) => history.has(d))) return preferred;
  const size = c.weekly ? 7 : c.on + c.off;
  let best = preferred % size;
  let bestScore = -1;
  for (let k = 0; k < size; k++) {
    const index = (preferred + k) % size;
    const score = window.filter((d) => isAutoWorkDay(d, scale, index, spread) === history.has(d)).length;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  }
  return best;
}

/** Dias entre [from] e [to] (inclusive) que caem nos dias da semana pedidos. No máximo 62 dias. */
export function daysInRange(from: string, to: string, weekdays: number[]): string[] {
  const start = dayDate(from).getTime();
  const end = dayDate(to).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) throw new BadRequestException('Período inválido: a data final precisa ser igual ou depois da inicial.');
  if ((end - start) / DAY_MS > 61) throw new BadRequestException('Período longo demais: escolha até 62 dias (ex.: um mês).');
  const wanted = new Set(weekdays);
  const days: string[] = [];
  for (let at = start; at <= end; at += DAY_MS) {
    const date = new Date(at);
    if (wanted.has(date.getUTCDay())) days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

/** Todos os dias do mês "2026-12". */
export function monthDays(month: string): string[] {
  const [year, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** Mês "2026-12" de um dia, primeiro e último dia. */
export const monthRange = (day: string) => {
  const days = monthDays(day.slice(0, 7));
  return { first: days[0], last: days[days.length - 1] };
};

export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export const issueKey = (i: Issue) => `${i.code}|${i.day}|${i.message}`;

/**
 * Problemas novos que a mudança cria na escala do motorista: compara o mês (ou meses) antes e depois da mudança.
 * [current]: escala gravada (dia -> turno); [changes]: dias que passam a ter escala (ou null, que viram folga).
 */
export function newIssues(current: Map<string, ScheduleDay>, changes: Map<string, ScheduleDay | null>): { errors: Issue[]; alerts: Issue[] } {
  const after = new Map(current);
  for (const [day, entry] of changes) {
    if (entry) after.set(day, entry);
    else after.delete(day);
  }
  const months = [...new Set([...changes.keys()].map((d) => d.slice(0, 7)))];
  const errors: Issue[] = [];
  const alerts: Issue[] = [];
  for (const month of months) {
    const { first, last } = monthRange(`${month}-01`);
    const run = (map: Map<string, ScheduleDay>) => {
      const entries = [...map.values()].filter((e) => e.day >= first && e.day <= last);
      const context = [...map.values()].filter((e) => e.day >= shiftDay(first, -7) && e.day < first);
      return checkSchedule(entries, first, last, context);
    };
    const before = new Set(run(current).map(issueKey));
    for (const issue of run(after)) {
      if (before.has(issueKey(issue))) continue;
      (issue.severity === 'ERRO' ? errors : alerts).push(issue);
    }
  }
  return { errors, alerts };
}

/** "2026-12-07" vira a data gravada (coluna só de dia). */
export const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** Texto limpo; vazio vira null. */
export const clean = (value: string | null | undefined, max: number) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;

/**
 * Situação da escala no dia: o motorista ainda não saiu, saiu com o veículo escalado ou saiu com outro.
 * [legs]: destinos do motorista no dia, do primeiro ao último.
 */
export function realization(assignedVehicleId: string | null, legs: { vehicleId: string; startedAt: Date }[]) {
  if (!legs.length) return { state: 'NAO_SAIU' as const, startedAt: null, vehicleId: null };
  const first = legs[0];
  const used = legs.map((l) => l.vehicleId);
  const state = !assignedVehicleId || used.includes(assignedVehicleId) ? ('SAIU' as const) : ('OUTRO_VEICULO' as const);
  return { state, startedAt: first.startedAt.toISOString(), vehicleId: first.vehicleId };
}

export const vehicleLabel = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

/**
 * Dias com ausência marcada ("colaborador|AAAA-MM-DD") no período: as gravações da escala não escalam trabalho neles.
 * [driverIds] vazio ou nulo: todos os colaboradores da empresa.
 */
export async function markedKeys(prisma: PrismaService, driverIds: string[] | null, from: string, to: string): Promise<Set<string>> {
  if (driverIds && !driverIds.length) return new Set();
  const rows = await prisma.scheduleMark.findMany({
    where: { day: { gte: dayDate(from), lte: dayDate(to) }, ...(driverIds ? { driverId: { in: driverIds } } : {}) },
    select: { driverId: true, day: true },
  });
  return new Set(rows.map((r) => `${r.driverId}|${r.day.toISOString().slice(0, 10)}`));
}

/** Sigla de um dia como na escala do portal, para o app: a mostrada, a descrição da legenda e se é ausência marcada. */
export interface DaySigla { code: string; codeLabel: string | null; absence: boolean }

/**
 * Siglas dos dias de [driverIds] em [days] como o portal mostra: ausência marcada (FE, AT...), sigla de trabalho da
 * empresa, turno (T, T1... numerado pelos horários do mês inteiro) ou folga (F), já com a sigla e a descrição
 * escolhidas na legenda. [legendValue]: a legenda gravada na empresa.
 */
export async function daySiglas(prisma: PrismaService, legendValue: unknown, driverIds: string[], days: string[]) {
  const legend = legendItems(legendValue);
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  const [marks, monthTimes] = await Promise.all([
    driverIds.length
      ? prisma.scheduleMark.findMany({ where: { driverId: { in: driverIds }, day: { gte: dayDate(days[0]), lte: dayDate(days[days.length - 1]) } }, select: { driverId: true, day: true, code: true } })
      : [],
    Promise.all(months.map(async (m) => {
      const [y, mo] = m.split('-').map(Number);
      const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
      const times = await prisma.assignment.findMany({ where: { day: { gte: dayDate(`${m}-01`), lte: dayDate(last) } }, select: { shiftStart: true, shiftEnd: true }, distinct: ['shiftStart', 'shiftEnd'] });
      return [m, shiftCodeMap(times.map((t) => ({ start: t.shiftStart, end: t.shiftEnd })))] as const;
    })),
  ]);
  const labelOf = (code: string) => legend.find((i) => i.code === code)?.label ?? null;
  const markOf = new Map(marks.map((m) => [`${m.driverId}|${m.day.toISOString().slice(0, 10)}`, m.code]));
  const shifts = new Map(monthTimes);
  return {
    /** Dia de trabalho: sigla da empresa ou do turno pelo horário. */
    work(day: string, row: { code?: string | null; shiftStart: string | null; shiftEnd: string | null }): DaySigla {
      const base = row.code && isCustomCode(row.code) ? row.code : (row.shiftStart && row.shiftEnd ? shifts.get(day.slice(0, 7))?.get(`${row.shiftStart}-${row.shiftEnd}`) : null) ?? 'T';
      return { code: shownCode(legend, base), codeLabel: labelOf(base), absence: false };
    },
    /** Dia sem escala: ausência marcada ou folga. */
    off(driverId: string, day: string): DaySigla {
      const mark = markOf.get(`${driverId}|${day}`);
      const base = mark ?? 'F';
      return { code: shownCode(legend, base), codeLabel: labelOf(base) ?? (mark ? null : 'Folga'), absence: !!mark };
    },
  };
}

/**
 * Quem está ausente hoje e até quando: a partir de hoje, os dias seguidos com a mesma sigla. [marks] em ordem de dia,
 * com o dia em AAAA-MM-DD.
 */
export function absencesToday(marks: { driverId: string; day: string; code: string }[], today: string): Map<string, { code: string; until: string }> {
  const byDriver = new Map<string, Map<string, string>>();
  for (const m of marks) {
    const days = byDriver.get(m.driverId) ?? new Map<string, string>();
    days.set(m.day, m.code);
    byDriver.set(m.driverId, days);
  }
  const next = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const out = new Map<string, { code: string; until: string }>();
  for (const [driverId, days] of byDriver) {
    const code = days.get(today);
    if (!code) continue;
    let until = today;
    while (days.get(next(until)) === code) until = next(until);
    out.set(driverId, { code, until });
  }
  return out;
}
