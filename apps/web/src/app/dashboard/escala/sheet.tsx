'use client';

import type { ReactNode } from 'react';
import { KIND_LABEL, customColor, isCustomCode, shownCode, type DayMark, type LegendItem } from '@/lib/schedule-legend';

/**
 * Escala do mês no formato da planilha da empresa: blocos por contrato e escala, com rota, frota/placa, escala,
 * turno e nome; um quadro por dia (sábado e domingo em vermelho); dias trabalhados e homem-hora (HHT) por pessoa e por
 * bloco; observações, legendas e totais no fim. Só apresenta os dados: a conferência legal continua na API.
 */

export interface SheetCell { code?: string | null; vehicle: string | null; vehicleId: string | null; front: string | null; workFrontId: string | null; destination: string | null; notes: string | null; start: string | null; end: string | null; risk: string | null }
export interface SheetDriver { id: string; name: string; matricula: string | null; workScale?: string | null; isRelief?: boolean }
export interface WorkScale { code: string; label: string; daily: number; until: string | null; agreement: boolean; note: string }
export interface SheetRow { driver: SheetDriver; days: Record<string, SheetCell>; marks?: Record<string, DayMark>; issues: { severity: 'ERRO' | 'ALERTA' }[] }
export interface SheetData {
  month: string;
  days: string[];
  rows: SheetRow[];
  vehicles: { id: string; label: string; unitId: string }[];
  fronts: { id: string; name: string; unitId: string }[];
  units?: { id: string; name: string }[];
  /** Escalas que o gestor pode escolher e o limite legal de horas do mês. */
  scales?: WorkScale[];
  monthLimit?: number;
  /** Legenda editada pela empresa (descrição das siglas fixas e dos turnos, e as siglas da empresa com tipo e cor). */
  legend?: LegendItem[];
}

const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const NO_UNIT = 'Sem contrato';
/** Siglas padrão da legenda (a empresa pode trocar a descrição delas). */
export const BASE_CODES = ['F', 'T'];
/** Siglas antigas (D, N, DN): o dia de trabalho agora é sempre T. Ficam fora da legenda, mesmo se a empresa tiver salvo descrição para elas. */
export const RETIRED_CODES = ['D', 'N', 'DN'];

/** Horas do turno sem o intervalo (1 h acima de 6 h; 15 min entre 4 e 6 h), como na conferência da API. */
export function hoursOf(cell: Pick<SheetCell, 'start' | 'end'>): number {
  if (!cell.start || !cell.end) return 0;
  let total = (toMin(cell.end) - toMin(cell.start)) / 60;
  if (total <= 0) total += 24;
  return total - (total > 6 ? 1 : total > 4 ? 0.25 : 0);
}
const fmtNumber = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
const fmtDuration = (n: number) => {
  const h = Math.floor(n);
  const m = Math.round((n - h) * 60);
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
};

/**
 * Diurno ou noturno pelo que predomina no turno (noturno = entre 22 h e 5 h); diurno/noturno quando o turno vira a
 * meia-noite com pelo menos 2 h de cada lado (ex.: 12:50 às 00:50).
 */
function periodOf(start: string, end: string): 'D' | 'N' | 'DN' {
  const s = toMin(start);
  let e = toMin(end);
  const crosses = e <= s;
  if (crosses) e += 24 * 60;
  let day = 0;
  let night = 0;
  for (let m = s; m < e; m += 10) {
    const t = m % (24 * 60);
    if (t >= 5 * 60 && t < 22 * 60) day += 10;
    else night += 10;
  }
  if (crosses && day >= 120 && night >= 120) return 'DN';
  return night > day ? 'N' : 'D';
}
const PERIOD_LABEL = { D: 'Diurno', N: 'Noturno', DN: 'Diurno/Noturno' } as const;

function mostFrequent(values: (string | null | undefined)[]): string | null {
  const count = new Map<string, number>();
  for (const v of values) if (v) count.set(v, (count.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const [v, n] of count) if (best == null || n > count.get(best)!) best = v;
  return best;
}

/** Escala pelo jeito que os dias caem no mês: 5X2 (segunda a sexta) ou trabalho x folga mais comum (5X1, 1X1...). */
function scaleOf(days: string[], worked: Set<string>): string {
  if (!worked.size) return '—';
  const onlyWeekdays = [...worked].every((d) => weekday(d) >= 1 && weekday(d) <= 5);
  if (onlyWeekdays && worked.size >= 15) return '5X2';
  const runs: { on: boolean; size: number }[] = [];
  for (const d of days) {
    const on = worked.has(d);
    const last = runs[runs.length - 1];
    if (last && last.on === on) last.size++;
    else runs.push({ on, size: 1 });
  }
  // As pontas do mês ficam de fora: começam ou terminam no meio do ciclo.
  const inner = runs.slice(1, -1);
  const onRuns = inner.filter((r) => r.on);
  const offRuns = inner.filter((r) => !r.on);
  // Poucos dias no mês (um dia avulso, uma cobertura) não formam uma escala.
  if (onRuns.length < 2 || offRuns.length < 2) return '—';
  return `${mostFrequent(onRuns.map((r) => String(r.size)))}X${mostFrequent(offRuns.map((r) => String(r.size)))}`;
}

/** Sigla de cada horário de turno: T (trabalho); numerada (T1, T2...) quando o mês tem mais de um horário. */
export function shiftCodes(rows: SheetRow[], days: string[]) {
  const times = new Set<string>();
  for (const r of rows) for (const d of days) {
    const c = r.days[d];
    if (c?.start && c.end) times.add(`${c.start}-${c.end}`);
  }
  const sorted = [...times].sort((a, b) => a.localeCompare(b));
  return new Map(sorted.map((key, i) => [key, sorted.length > 1 ? `T${i + 1}` : 'T']));
}

const COLORS: Record<string, { bg: string; fg: string }> = {
  T: { bg: '#a5d15a', fg: '#1f2a10' },
  F: { bg: '#c7ccd3', fg: '#1e293b' },
};
/** Quantos dias cada sigla da empresa aparece no mês: ausências marcadas e dias de trabalho com sigla própria. */
export function customCodeDays(rows: Pick<SheetRow, 'days' | 'marks'>[], days: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) for (const d of days) {
    const code = r.days[d] ? r.days[d].code : r.marks?.[d]?.code;
    if (code) out.set(code, (out.get(code) ?? 0) + 1);
  }
  return out;
}

export const colorOf = (code: string) => COLORS[code.replace(/\d+$/, '')] ?? COLORS.T;

interface Line {
  row: SheetRow;
  unit: string;
  route: string;
  plate: string;
  scale: string;
  /** A escala foi escolhida pelo gestor (senão, reconhecida pelo jeito que os dias caem no mês). */
  scaleSet: boolean;
  period: string;
  worked: number;
  hours: number;
}

/** Em colunas como rota e placa, linhas seguidas iguais viram uma célula só (como as duplas da escala 1x1). */
function spans(lines: Line[], key: (l: Line) => string) {
  const out = lines.map(() => 1);
  for (let i = lines.length - 1; i > 0; i--) {
    if (key(lines[i]) === key(lines[i - 1]) && key(lines[i]) !== '—') {
      out[i - 1] += out[i];
      out[i] = 0;
    }
  }
  return out;
}

export function ScheduleSheet({
  data,
  company,
  compact = false,
  showEmpty = false,
  include,
  onCell,
  onDriver,
  driverExtra,
  onScale,
  onRoute,
  onPlate,
  onPeriod,
  hidePlate = false,
  onEditLegend,
}: {
  data: SheetData;
  company?: string | null;
  /** Impressão: tudo menor para caber no A4 deitado. */
  compact?: boolean;
  /** Mostra também quem não tem escala no mês (para o gestor montar). */
  showEmpty?: boolean;
  /** Mostra também estes colaboradores sem escala no mês (incluídos um a um pelo gestor). */
  include?: Set<string>;
  /** Clique na FROTA PLACA: escolher o veículo dos colaboradores daquela linha. */
  onPlate?: (rows: SheetRow[], plate: string) => void;
  /** Clique no TURNO: escolher o horário (diurno, noturno...) dos colaboradores daquela linha. */
  onPeriod?: (rows: SheetRow[], period: string) => void;
  /** Esconde a coluna FROTA PLACA (tela e impressão). */
  hidePlate?: boolean;
  /** Botão "Editar legenda" abaixo da legenda. */
  onEditLegend?: () => void;
  onCell?: (row: SheetRow, day: string, cell: SheetCell | null) => void;
  onDriver?: (row: SheetRow) => void;
  driverExtra?: (row: SheetRow) => ReactNode;
  /** Clique na coluna ESCALA de um bloco: escolher a escala dos motoristas dele. */
  onScale?: (rows: SheetRow[], current: string) => void;
  /** Clique na coluna ROTA: escolher a frente de trabalho dos colaboradores daquela rota. */
  onRoute?: (rows: SheetRow[], route: string) => void;
}) {
  const { days } = data;
  const unitName = new Map((data.units ?? []).map((u) => [u.id, u.name]));
  const vehicleUnit = new Map(data.vehicles.map((v) => [v.id, v.unitId]));
  const frontUnit = new Map(data.fronts.map((f) => [f.id, f.unitId]));
  const codes = shiftCodes(data.rows, days);
  const dailyOf = (code?: string | null) => (data.scales ?? []).find((x) => x.code === code)?.daily ?? 0;
  const limit = data.monthLimit ?? null;

  const lines: Line[] = data.rows
    .map((row) => {
      const cells = days.map((d) => row.days[d]).filter((c): c is SheetCell => !!c);
      const unitId = mostFrequent(cells.map((c) => (c.vehicleId ? vehicleUnit.get(c.vehicleId) : c.workFrontId ? frontUnit.get(c.workFrontId) : null)));
      const periods = new Set(cells.filter((c) => c.start && c.end).map((c) => periodOf(c.start!, c.end!)));
      const period = periods.size === 1 ? PERIOD_LABEL[[...periods][0]] : periods.size ? PERIOD_LABEL.DN : '—';
      return {
        row,
        unit: (unitId && unitName.get(unitId)) || NO_UNIT,
        // Folguista: rota e escala "FOLGUISTA" (como na planilha); cada dia dele diz de quem cobre a folga.
        route: row.driver.isRelief ? 'FOLGUISTA' : mostFrequent(cells.map((c) => c.front ?? c.destination)) ?? '—',
        plate: mostFrequent(cells.map((c) => c.vehicle)) ?? '—',
        scale: row.driver.isRelief ? 'FOLGUISTA' : row.driver.workScale ?? scaleOf(days, new Set(days.filter((d) => row.days[d]))),
        scaleSet: !!row.driver.workScale || !!row.driver.isRelief,
        period,
        worked: cells.length,
        // Dia com horário: as horas do turno; sem horário: a jornada padrão da escala escolhida.
        hours: cells.reduce((s, c) => s + (c.start && c.end ? hoursOf(c) : dailyOf(row.driver.workScale)), 0),
      };
    })
    .filter((l) => showEmpty || l.worked > 0 || Object.keys(l.row.marks ?? {}).length > 0 || !!include?.has(l.row.driver.id));

  const groups = new Map<string, Line[]>();
  for (const l of lines) {
    const key = l.worked ? `${l.unit}|${l.scale}` : '|';
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const sections = [...groups]
    .sort(([a], [b]) => (a === '|' ? 1 : b === '|' ? -1 : a.localeCompare(b, 'pt-BR')))
    .map(([key, items]) => ({
      key,
      title: key === '|' ? 'SEM ESCALA NO MÊS' : key.split('|')[1] === '—' ? `${key.split('|')[0].toUpperCase()} — DIAS AVULSOS` : `${key.split('|')[0].toUpperCase()} — ESCALA ${key.split('|')[1]}`,
      items: items.sort((a, b) => a.route.localeCompare(b.route, 'pt-BR') || a.row.driver.name.localeCompare(b.row.driver.name, 'pt-BR')),
    }));

  const totalHours = lines.reduce((s, l) => s + l.hours, 0);
  const byUnit = new Map<string, number>();
  for (const l of lines) if (l.worked) byUnit.set(l.unit, (byUnit.get(l.unit) ?? 0) + 1);
  const people = [...byUnit.values()].reduce((s, n) => s + n, 0);
  const notes = lines.flatMap((l) => {
    const out = new Map<string, string[]>();
    for (const d of days) {
      const c = l.row.days[d];
      for (const text of [c?.notes, c?.risk ? `Fora da lei com risco assumido — ${c.risk}` : null]) if (text) out.set(text, [...(out.get(text) ?? []), d.slice(8)]);
    }
    return [...out].map(([text, ds]) => `${l.row.driver.name} (${ds.length > 3 ? `${ds.length} dias` : `dia ${ds.join(', ')}`}): ${text}`);
  });
  const monthName = new Date(`${data.month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' de ', ' ').toUpperCase();

  const s = compact
    ? { text: 'text-[8px] leading-tight', day: 'h-[17px] overflow-hidden', info: 'px-0.5 break-words', name: '', title: 'text-[14px] py-1', section: 'text-[9px] pt-1.5' }
    : { text: 'text-[11px]', day: 'w-[34px] min-w-[34px] h-8', info: 'px-1.5', name: 'min-w-[150px]', title: 'text-lg py-2', section: 'text-xs pt-4' };
  const dark = 'bg-[#3a3d42] text-[#ffffff]';
  const info = hidePlate ? 4 : 5;
  const cols = info + days.length + 2;
  const legendMap = new Map((data.legend ?? []).map((i) => [i.code, i.label]));
  const customItem = new Map((data.legend ?? []).filter((i) => isCustomCode(i.code)).map((i) => [i.code, i]));
  // Dias de cada sigla da empresa no mês (férias, atestado, treinamento...), entre os colaboradores da grade.
  const codeDays = customCodeDays(lines.map((l) => l.row), days);
  // Sigla que aparece: F, T e turnos podem ter outra sigla escolhida na legenda (ex.: FG para folga).
  const shown = (code: string) => shownCode(data.legend, code);

  return (
    <div className={`schedule-sheet ${s.text} text-slate-900`} style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      <table className="w-full border-separate" style={{ borderSpacing: compact ? 1 : 2, tableLayout: compact ? 'fixed' : undefined }}>
        {compact && (
          // Impressão: a grade sempre ocupa a largura da folha; os dias dividem o espaço que sobra.
          <colgroup>
            {(hidePlate ? [9, 5, 7.5, 12] : [7.5, 6, 4, 7, 10]).map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}
            {days.map((d) => <col key={d} style={{ width: `${57.5 / days.length}%` }} />)}
            <col style={{ width: '3.5%' }} />
            <col style={{ width: '4.5%' }} />
          </colgroup>
        )}
        <thead>
          <tr>
            <th colSpan={info + days.length} className={`${dark} ${s.title} rounded-sm text-center font-extrabold tracking-wide`}>
              ESCALAS DE TRABALHO — {monthName}{company ? ` — ${company.toUpperCase()}` : ''}
            </th>
            <th colSpan={2} className={`${dark} rounded-sm text-center text-[0.85em] font-bold italic leading-tight`}>HOMEM HORA<br />TRABALHADA</th>
          </tr>
          <tr>
            {['ROTA', 'FROTA PLACA', 'ESCALA', 'TURNO', 'NOME'].filter((h) => !hidePlate || h !== 'FROTA PLACA').map((h, i) => (
              <th key={h} rowSpan={2} className={`${i === 0 ? 'bg-[#b91c1c] text-[#ffffff]' : dark} ${s.info} rounded-sm text-center font-bold`}>{h}</th>
            ))}
            {days.map((d) => {
              const weekend = weekday(d) === 0 || weekday(d) === 6;
              return <th key={d} className={`${s.day} rounded-sm text-center text-[0.8em] font-semibold text-[#ffffff] ${weekend ? 'bg-[#c0262d]' : 'bg-[#16346b]'}`}>{WEEKDAYS[weekday(d)]}</th>;
            })}
            <th className={`${dark} rounded-sm px-1 text-center text-[0.8em] font-bold`}>DIAS</th>
            <th rowSpan={2} className={`${dark} rounded-sm px-1 text-center font-bold`}>HHT</th>
          </tr>
          <tr>
            {days.map((d) => <th key={d} className={`${s.day} rounded-sm bg-[#3a3d42] text-center font-semibold text-[#ffffff]`}>{Number(d.slice(8))}</th>)}
            <th className={`${dark} rounded-sm px-1 text-center text-[0.8em] font-bold`}>TRAB.</th>
          </tr>
        </thead>
        {sections.map((section) => {
          const routeSpan = spans(section.items, (l) => `${l.route}|${l.plate}`);
          const periodSpan = spans(section.items, (l) => `${l.route}|${l.plate}|${l.period}`);
          return (
            <tbody key={section.key}>
              <tr>
                <td colSpan={cols} className={`${s.section} text-center font-bold`}>{section.title}</td>
              </tr>
              {section.items.map((l, i) => (
                <tr key={l.row.driver.id} className="break-inside-avoid">
                  {routeSpan[i] > 0 && (
                    <>
                      <td rowSpan={routeSpan[i]} className={`${s.info} rounded-sm bg-[#b91c1c] text-center font-bold text-[#ffffff] ${onRoute && l.route !== 'FOLGUISTA' ? 'p-0' : ''}`}>
                        {onRoute && l.route !== 'FOLGUISTA' ? (
                          <button type="button" onClick={() => onRoute(section.items.slice(i, i + routeSpan[i]).map((x) => x.row), l.route)} title="Escolher a frente de trabalho" className="flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 px-1.5 font-bold hover:bg-[#ffffff]/10">
                            {l.route}
                            <span className="text-[10px] font-semibold opacity-80">{l.route === '—' ? 'escolher' : 'editar'}</span>
                          </button>
                        ) : l.route}
                      </td>
                      {!hidePlate && (
                        <td rowSpan={routeSpan[i]} className={`${s.info} ${dark} rounded-sm text-center font-semibold ${onPlate && l.route !== 'FOLGUISTA' ? 'p-0' : ''}`}>
                          {onPlate && l.route !== 'FOLGUISTA' ? (
                            <button type="button" onClick={() => onPlate(section.items.slice(i, i + routeSpan[i]).map((x) => x.row), l.plate)} title="Escolher o veículo (frota e placa)" className="flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 px-1 font-semibold hover:bg-[#ffffff]/10">
                              {l.plate}
                              <span className="text-[10px] font-semibold opacity-80">{l.plate === '—' ? 'escolher' : 'editar'}</span>
                            </button>
                          ) : l.plate}
                        </td>
                      )}
                    </>
                  )}
                  {i === 0 && (
                    <td rowSpan={section.items.length} className={`${s.info} ${dark} rounded-sm p-0 text-center text-[1.25em] font-bold`}>
                      {onScale ? (
                        <button type="button" onClick={() => onScale(section.items.map((x) => x.row), l.scale)} title="Escolher a escala deste bloco" className="flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 hover:bg-[#ffffff]/10">
                          {l.scale}
                          <span className="text-[10px] font-semibold opacity-80">{l.scaleSet ? 'editar' : 'escolher'}</span>
                        </button>
                      ) : l.scale}
                    </td>
                  )}
                  {periodSpan[i] > 0 && (
                    <td rowSpan={periodSpan[i]} className={`${s.info} ${dark} rounded-sm text-center ${onPeriod && l.route !== 'FOLGUISTA' ? 'p-0' : ''}`}>
                      {onPeriod && l.route !== 'FOLGUISTA' ? (
                        <button type="button" onClick={() => onPeriod(section.items.slice(i, i + periodSpan[i]).map((x) => x.row), l.period)} title="Escolher o turno (diurno, noturno...)" className="flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 px-1 hover:bg-[#ffffff]/10">
                          {l.period}
                          <span className="text-[10px] font-semibold opacity-80">{l.period === '—' ? 'escolher' : 'editar'}</span>
                        </button>
                      ) : l.period}
                    </td>
                  )}
                  <td className={`${s.info} ${s.name} rounded-sm bg-gradient-to-r from-[#16346b] via-[#2563a8] to-[#16346b] text-center font-bold uppercase text-[#ffffff]`}>
                    {onDriver ? (
                      <button type="button" title="Ajustar os dias de trabalho no mês" onClick={() => onDriver(l.row)} className="w-full py-1 font-bold uppercase hover:underline">{l.row.driver.name}</button>
                    ) : l.row.driver.name}
                    {driverExtra?.(l.row)}
                  </td>
                  {days.map((d) => {
                    const c = l.row.days[d];
                    const mark = c ? undefined : l.row.marks?.[d];
                    // Sigla do dia: ausência marcada, sigla de trabalho da empresa, turno (T, T1...) ou folga.
                    const custom = mark?.code ?? c?.code ?? null;
                    const code = custom ?? (c ? (c.start && c.end ? codes.get(`${c.start}-${c.end}`) ?? 'T' : 'T') : 'F');
                    const color = custom ? customColor(customItem.get(custom)) : colorOf(code);
                    const markText = mark ? [customItem.get(mark.code)?.label ?? mark.code, mark.notes, mark.by ? `marcado por ${mark.by}` : null].filter(Boolean).join(' · ') : null;
                    const title = c ? [c.code ? customItem.get(c.code)?.label ?? c.code : null, c.start && c.end ? `${c.start}–${c.end}` : 'Sem horário', c.vehicle, c.front, c.destination, c.notes, c.risk ? `Fora da lei (${c.risk})` : null].filter(Boolean).join(' · ') : markText ?? 'Folga';
                    const style = { backgroundColor: color.bg, color: color.fg, boxShadow: c?.risk ? 'inset 0 0 0 2px #dc2626' : undefined };
                    return (
                      <td key={d} className={`${s.day} rounded-sm p-0 text-center font-semibold`} style={style}>
                        {onCell ? (
                          <button type="button" title={`${l.row.driver.name}, dia ${Number(d.slice(8))}: ${title}`} onClick={() => onCell(l.row, d, c ?? null)} className="h-full w-full font-semibold hover:brightness-110 hover:ring-2 hover:ring-slate-900/40">{shown(code)}</button>
                        ) : shown(code)}
                      </td>
                    );
                  })}
                  <td className="rounded-sm border border-slate-300 bg-white px-1 text-center">{l.worked}</td>
                  <td className={`rounded-sm border px-1 text-center ${limit != null && l.hours > limit ? 'border-[#dc2626] bg-[#fee2e2] font-bold text-[#991b1b]' : 'border-slate-300 bg-white'}`} title={limit != null ? `Limite legal do mês: ${fmtNumber(limit)} h` : undefined}>
                    {fmtNumber(l.hours)}
                    {limit != null && !compact && <span className="block text-[9px] font-normal opacity-70">lim. {fmtNumber(Math.round(limit))}</span>}
                  </td>
                </tr>
              ))}
              {section.key !== '|' && (
                <tr>
                  <td colSpan={5 + days.length} />
                  <td className="whitespace-nowrap rounded-sm bg-[#9cc3ea] px-0.5 text-center text-[0.85em] font-bold">TOTAL =</td>
                  <td className="rounded-sm border border-slate-300 bg-white px-1 text-center font-bold text-[#c0262d]">{fmtNumber(section.items.reduce((t, x) => t + x.hours, 0))}</td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>

      <div className={`mt-3 grid gap-2 break-inside-avoid ${compact ? 'grid-cols-[1fr_1fr_170px]' : 'grid-cols-1 md:grid-cols-[1fr_1fr_220px]'}`}>
        <div className={`overflow-hidden rounded-sm border border-slate-300 ${compact ? 'col-span-2' : 'md:col-span-2'}`}>
          <p className="bg-[#c7ccd3] px-2 py-0.5 font-bold">OBS:</p>
          <div className="min-h-[2.5em] bg-[#fbbf24] px-2 py-1 font-semibold italic">
            {notes.length ? notes.map((n) => <p key={n}>{n}</p>) : <p className="text-amber-900/60">Sem observações no mês.</p>}
          </div>
        </div>
        <div className={`flex flex-col gap-2 ${compact ? 'col-start-3 row-span-2 row-start-1' : 'md:col-start-3 md:row-span-2 md:row-start-1'}`}>
          <div className="overflow-hidden rounded-sm border border-slate-300 text-center">
            <p className="px-3 py-1 font-bold">TOTAL GERAL HORAS =</p>
            <p className="bg-[#ef4444] py-1 text-[1.2em] font-bold text-[#ffffff]">{fmtNumber(totalHours)}</p>
          </div>
          <div className="overflow-hidden rounded-sm border border-slate-300 text-center">
            <p className="px-3 py-1 font-bold">TOTAL DE COLABORADORES:</p>
            {[...byUnit].map(([u, n]) => <p key={u} className="border-t border-white bg-[#ef4444] px-2 font-bold text-[#ffffff]">{u.toUpperCase()}: {n}</p>)}
            <p className="border-t border-white bg-[#ef4444] px-2 font-bold text-[#ffffff]">TOTAL: {people}</p>
          </div>
        </div>
        <div className="overflow-hidden rounded-sm border border-slate-300">
          <p className="bg-[#1d6fc0] px-2 py-0.5 text-center font-bold text-[#ffffff]">LEGENDA — TURNOS</p>
          {codes.size ? [...codes].map(([key, code]) => {
            const [start, end] = key.split('-');
            const color = colorOf(code);
            const total = (toMin(end) - toMin(start) + (toMin(end) <= toMin(start) ? 1440 : 0)) / 60;
            const pause = total - hoursOf({ start, end });
            return (
              <p key={key} className="flex items-center gap-2 border-t border-slate-200 px-2 py-0.5">
                <span className="inline-block min-w-[2.6em] rounded-sm px-1 text-center font-bold" style={{ backgroundColor: color.bg, color: color.fg }}>{shown(code)}</span>
                {legendMap.get(code) ? `${legendMap.get(code)} · ` : ''}{start} às {end}{pause ? ` com ${fmtDuration(pause)} de refeição` : ''} · {fmtDuration(hoursOf({ start, end }))} trabalhadas
              </p>
            );
          }) : <p className="px-2 py-1 text-slate-500">Nenhum turno com horário no mês.</p>}
        </div>
        <div className="overflow-hidden rounded-sm border border-slate-300">
          <p className="bg-[#15803d] px-2 py-0.5 text-center font-bold text-[#ffffff]">LEGENDA — SIGLAS</p>
          {[
            ['F', 'Folga'],
            ['T', 'Trabalho (T1, T2... = horários da legenda de turnos)'],
          ].map(([code, label]) => (
            <p key={code} className="flex items-center gap-2 border-t border-slate-200 px-2 py-0.5">
              <span className="inline-block min-w-[2.6em] rounded-sm px-1 text-center font-bold" style={{ backgroundColor: colorOf(code).bg, color: colorOf(code).fg }}>{shown(code)}</span>{legendMap.get(code) ?? label}
            </p>
          ))}
          {[...customItem.values()].map((i) => (
            <p key={i.code} className="flex items-center gap-2 border-t border-slate-200 px-2 py-0.5">
              <span className="inline-block min-w-[2.6em] rounded-sm px-1 text-center font-bold" style={{ backgroundColor: customColor(i).bg, color: customColor(i).fg }}>{i.code}</span>
              {i.label}{i.kind && <span className="text-[0.85em] text-slate-500">({KIND_LABEL[i.kind].toLowerCase()})</span>}
              {!!codeDays.get(i.code) && <span className="ml-auto shrink-0 font-semibold tabular-nums">{codeDays.get(i.code)} {codeDays.get(i.code) === 1 ? 'dia' : 'dias'}</span>}
            </p>
          ))}
          <p className="flex items-center gap-2 border-t border-slate-200 px-2 py-0.5">
            <span className="inline-block min-w-[2.6em] rounded-sm bg-white px-1 text-center font-bold" style={{ boxShadow: 'inset 0 0 0 2px #dc2626' }}>!</span>Gravado fora da lei, com risco assumido
          </p>
          {onEditLegend && (
            <button type="button" onClick={onEditLegend} className="w-full border-t border-slate-200 px-2 py-1 text-center font-semibold text-[#1d4ed8] hover:bg-slate-50 print:hidden">Editar legenda e siglas</button>
          )}
        </div>
      </div>
    </div>
  );
}
