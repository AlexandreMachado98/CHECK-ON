// ─── Relatório gerencial: período, comparação e exportação (PDF e planilha) ─────────────────
//
// Os números vêm prontos da API (GET /dashboard/report e /dashboard/report/vehicles), já
// filtrados pela empresa e pelos contratos de quem está logado. Aqui só se formata.

import { formatDateTime } from './checklist-pdf';
import { DANGER, GOOD, MARGIN, MUTED, TEXT, WARN, createPdf, type Rgb } from './pdf-kit';
import { downloadTable, type SheetValue } from './excel-kit';

export type PeriodKey = '7d' | '30d' | '90d' | '12m' | 'all' | 'custom';

export interface ReportTotals {
  inspections: { total: number; completed: number; withNc: number; compliant: number };
  complianceRate: number | null;
  ncs: { total: number; active: number };
}

/** Canais do passageiro no período (avaliações de direção e sugestões de melhoria). */
export interface PassengerTotals {
  driving: { count: number; average: number | null; alerts: number; alertsTreated: number };
  suggestions: { received: number; archived: number; prioritized: number; resolved: number; open: number; withDue: number; onTime: number; rated: number; average: number | null };
}

export interface Report extends ReportTotals {
  period: { key: PeriodKey; from: string | null; to: string | null };
  unit: { id: string; name: string; client?: string | null } | null;
  ncs: ReportTotals['ncs'] & { bySeverity: Record<string, number> };
  topVehicles: { vehicleId: string; plate: string; count: number }[];
  /** Ausente em API antiga. */
  passengers?: PassengerTotals;
  previous: (ReportTotals & { from: string; to: string }) | null;
}

export interface VehicleReportRow {
  plate: string;
  prefix: string | null;
  model: string | null;
  fleet: string;
  unit: string | null;
  status: string;
  inspections: number;
  completed: number;
  withNc: number;
  complianceRate: number | null;
  ncsOpened: number;
  activeNcs: number;
  lastInspection: string | null;
}

export interface ReportContext {
  companyName?: string | null;
  generatedBy?: string | null;
}

const TIME_ZONE = 'America/Sao_Paulo';
const PRESET_LABEL: Record<string, string> = { '7d': '7 dias', '30d': '30 dias', '90d': '90 dias', '12m': '12 meses' };
const STATUS_LABEL: Record<string, string> = { LIBERADO: 'Liberado', ATENCAO: 'Atenção', BLOQUEADO: 'Bloqueado' };

/** "25/10/2026" no horário da empresa. */
export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE });
}

/** Último dia do intervalo: o fim vem exclusivo (meia-noite do dia seguinte). */
function lastDay(toExclusive: string): string {
  return formatDay(new Date(new Date(toExclusive).getTime() - 1).toISOString());
}

/** "últimos 30 dias (desde 25/10/2026)" / "01/10/2026 a 31/10/2026" / "todo o histórico". */
export function describePeriod(period: Report['period']): string {
  if (period.key === 'all' || !period.from) return 'todo o histórico';
  if (period.key === 'custom' && period.to) {
    const first = formatDay(period.from);
    const last = lastDay(period.to);
    return first === last ? first : `${first} a ${last}`;
  }
  return `últimos ${PRESET_LABEL[period.key] ?? period.key} (desde ${formatDay(period.from)})`;
}

/** "01/09/2026 a 30/09/2026": o período anterior, para a legenda da comparação. */
export function describePrevious(previous: { from: string; to: string }): string {
  return `${formatDay(previous.from)} a ${lastDay(previous.to)}`;
}

export interface Delta {
  /** "+12%", "−5 p.p.", "=" */
  text: string;
  /** Melhorou, piorou ou ficou igual (para a cor). */
  tone: 'good' | 'bad' | 'neutral';
}

/**
 * Variação em relação ao período anterior. `higherIsBetter`: conformidade sobe = bom; NCs sobem = ruim.
 * Conformidade em pontos percentuais; contagens em %. Sem base de comparação: null.
 */
export function delta(current: number | null, previous: number | null | undefined, kind: 'count' | 'points', higherIsBetter: boolean): Delta | null {
  if (current == null || previous == null) return null;
  const diff = kind === 'points' ? current - previous : previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
  if (diff == null) return null;
  if (diff === 0) return { text: '=', tone: 'neutral' };
  const sign = diff > 0 ? '+' : '−';
  const text = `${sign}${Math.abs(diff)}${kind === 'points' ? ' p.p.' : '%'}`;
  return { text, tone: diff > 0 === higherIsBetter ? 'good' : 'bad' };
}

/** Nome do arquivo: relatorio-checkon-2026-10-01-a-2026-10-31-mina-norte. */
export function reportFileName(report: Report, extension: string): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
  const period = !report.period.from
    ? 'historico'
    : `${day(report.period.from)}-a-${day(report.period.to ? new Date(new Date(report.period.to).getTime() - 1).toISOString() : new Date().toISOString())}`;
  const unit = report.unit ? `-${report.unit.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : '';
  return `relatorio-checkon-${period}${unit}.${extension}`;
}

function percent(value: number | null): string {
  return value == null ? '—' : `${value}%`;
}

/** Linhas da planilha/tabela por veículo, no mesmo formato nos dois arquivos. */
export const VEHICLE_COLUMNS = [
  'Placa', 'Prefixo', 'Modelo', 'Frota', 'Contrato', 'Situação', 'Inspeções', 'Com NC', 'Conformidade', 'NCs abertas no período', 'NCs ativas hoje', 'Última inspeção',
];

export function vehicleCells(row: VehicleReportRow): string[] {
  return [
    row.plate,
    row.prefix ?? '',
    row.model ?? '',
    row.fleet,
    row.unit ?? '',
    STATUS_LABEL[row.status] ?? row.status,
    String(row.inspections),
    String(row.withNc),
    percent(row.complianceRate),
    String(row.ncsOpened),
    String(row.activeNcs),
    row.lastInspection ? formatDateTime(row.lastInspection) : 'Sem inspeção no período',
  ];
}

/** "4,2" (uma casa, vírgula) ou "-" sem valor. */
function rating(value: number | null): string {
  return value === null ? '-' : value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Linhas dos canais do passageiro (iguais no PDF e na planilha). */
export function passengerLines(p: PassengerTotals): [string, string][] {
  const s = p.suggestions;
  return [
    ['Avaliações de direção (Como estou dirigindo)', String(p.driving.count)],
    ['Nota média da direção (1 a 5)', rating(p.driving.average)],
    ['Alertas de direção (nota 1-2 ou celular) / tratados', `${p.driving.alerts} / ${p.driving.alertsTreated}`],
    ['Sugestões de melhoria recebidas / arquivadas', `${s.received} / ${s.archived}`],
    ['Sugestões priorizadas / resolvidas', `${s.prioritized} / ${s.resolved}`],
    ['Resolvidas no prazo', s.withDue ? `${s.onTime} de ${s.withDue}` : '-'],
    ['Nota da empresa nas sugestões (só priorizadas)', s.rated ? `${rating(s.average)} (${s.rated} ${s.rated === 1 ? 'avaliação' : 'avaliações'})` : '-'],
  ];
}

/** Planilha (.xlsx): aba de resumo (com a comparação e os canais do passageiro) e a aba por veículo. */
export async function downloadReportXlsx(report: Report, rows: VehicleReportRow[], context: ReportContext = {}) {
  const prev = report.previous;
  const summary: SheetValue[][] = [
    ['Indicador', 'No período', ...(prev ? [`Anterior (${describePrevious(prev)})`] : [])],
    ['Inspeções', report.inspections.total, ...(prev ? [prev.inspections.total] : [])],
    ['Inspeções concluídas', report.inspections.completed, ...(prev ? [prev.inspections.completed] : [])],
    ['Conformidade (%)', report.complianceRate, ...(prev ? [prev.complianceRate] : [])],
    ['Inspeções com problema', report.inspections.withNc, ...(prev ? [prev.inspections.withNc] : [])],
    ['Não conformidades abertas no período', report.ncs.total, ...(prev ? [prev.ncs.total] : [])],
    ['Dessas, ainda ativas', report.ncs.active, ...(prev ? [prev.ncs.active] : [])],
    ['NCs críticas', report.ncs.bySeverity.CRITICAL ?? 0],
    ['NCs altas', report.ncs.bySeverity.HIGH ?? 0],
    ['NCs médias', report.ncs.bySeverity.MEDIUM ?? 0],
    ['NCs baixas', report.ncs.bySeverity.LOW ?? 0],
    ...(report.passengers ? passengerLines(report.passengers) : []),
  ];
    const vehicles: SheetValue[][] = [
    VEHICLE_COLUMNS,
    ...rows.map((row) => [
      row.plate, row.prefix, row.model, row.fleet, row.unit, STATUS_LABEL[row.status] ?? row.status, row.inspections, row.withNc,
      row.complianceRate, row.ncsOpened, row.activeNcs, row.lastInspection ? formatDateTime(row.lastInspection) : 'Sem inspeção no período',
    ]),
  ];
  const subtitle = [report.unit ? `Contrato: ${report.unit.name}` : 'Todos os contratos', `Período: ${describePeriod(report.period)}`].join('  ·  ');
  await downloadTable(reportFileName(report, 'xlsx'), [
    { name: 'Resumo', title: 'Relatório de inspeções', rows: summary, note: 'Conformidade: inspeções sem nenhum item reprovado, em % das concluídas.' },
    { name: 'Por veículo', title: `Inspeções por veículo (${rows.length.toLocaleString('pt-BR')})`, rows: vehicles, note: 'Conformidade em %.' },
  ], { subtitle, companyName: context.companyName, generatedBy: context.generatedBy });
}

/** PDF do relatório: capa com os números do período, comparação, gravidade das NCs, canais do passageiro e a tabela por veículo. */
export async function downloadReportPdf(report: Report, rows: VehicleReportRow[], context: ReportContext = {}) {
  const pdf = await createPdf('landscape');
  const prev = report.previous;
  const contract = report.unit ? `${report.unit.name}${report.unit.client ? ` · ${report.unit.client}` : ''}` : 'Todos os contratos';
  const conformity = report.complianceRate;
  pdf.cover({
    kind: 'Relatório gerencial',
    title: 'Relatório de inspeções',
    subtitle: `${contract} · ${describePeriod(report.period)}`,
    highlights: [
      { label: 'Inspeções', value: report.inspections.total.toLocaleString('pt-BR') },
      { label: 'Conformidade', value: percent(conformity), tone: conformity == null ? 'neutral' : conformity >= 90 ? 'good' : conformity >= 70 ? 'warn' : 'bad' },
      { label: 'NCs abertas no período', value: report.ncs.total.toLocaleString('pt-BR'), tone: report.ncs.total ? 'warn' : 'good' },
      { label: 'NCs ainda ativas', value: report.ncs.active.toLocaleString('pt-BR'), tone: report.ncs.active ? 'bad' : 'good' },
    ],
    meta: [
      ['Empresa', context.companyName],
      ['Contrato', contract],
      ['Período', describePeriod(report.period)],
      ['Comparado com', prev ? describePrevious(prev) : null],
      ['Gerado em', formatDateTime(new Date().toISOString())],
      ['Gerado por', context.generatedBy],
    ],
  });

  let y = pdf.newPage();
  const compare = (current: number | null, previous: number | null | undefined, kind: 'count' | 'points', higherIsBetter: boolean) => delta(current, previous, kind, higherIsBetter);
  const deltas: (Delta | null)[] = [];
  const line = (label: string, current: number | null, previous: number | null | undefined, kind: 'count' | 'points', higherIsBetter: boolean, show: (v: number | null) => string) => {
    const d = prev ? compare(current, previous, kind, higherIsBetter) : null;
    deltas.push(d);
    return [label, show(current), ...(prev ? [show(previous ?? null), d?.text ?? '–'] : [])];
  };
  const count = (v: number | null) => (v == null ? '–' : v.toLocaleString('pt-BR'));
  y = pdf.kpis([
    { label: 'Inspeções', value: count(report.inspections.total), hint: `${count(report.inspections.completed)} concluídas` },
    { label: 'Conformidade', value: percent(conformity), tone: conformity == null ? 'neutral' : conformity >= 90 ? 'good' : conformity >= 70 ? 'warn' : 'bad', hint: 'Sem nenhum item reprovado' },
    { label: 'Com problema', value: count(report.inspections.withNc), tone: report.inspections.withNc ? 'warn' : 'neutral', hint: 'Inspeções com algum item reprovado' },
    { label: 'NCs abertas', value: count(report.ncs.total), hint: `${count(report.ncs.active)} ainda ativas` },
  ], y);

  y = pdf.section('Resumo do período', y, prev ? `Comparado com ${describePrevious(prev)}` : undefined);
  const summary = [
    line('Inspeções', report.inspections.total, prev?.inspections.total, 'count', true, count),
    line('Conformidade (sem nenhum item reprovado)', report.complianceRate, prev?.complianceRate, 'points', true, percent),
    line('Inspeções com problema', report.inspections.withNc, prev?.inspections.withNc, 'count', false, count),
    line('Não conformidades abertas', report.ncs.total, prev?.ncs.total, 'count', false, count),
    ['Dessas, ainda ativas', count(report.ncs.active), ...(prev ? [count(prev.ncs.active), ''] : [])],
  ];
  y = pdf.table({
    startY: y,
    head: [['Indicador', 'No período', ...(prev ? ['Período anterior', 'Variação'] : [])]],
    body: summary,
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 100 }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } },
    headStyles: { halign: 'left' },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index > 0) data.cell.styles.halign = 'right';
      if (data.section !== 'body' || data.column.index !== 3) return;
      const tone = deltas[data.row.index]?.tone;
      data.cell.styles.textColor = tone === 'good' ? GOOD : tone === 'bad' ? DANGER : MUTED;
    },
  });

  // Gravidade: barras proporcionais ao total de NCs do período.
  y = pdf.section('Não conformidades por gravidade', y);
  const severity = report.ncs.bySeverity;
  const levels: [string, string, Rgb][] = [['CRITICAL', 'Crítica', DANGER], ['HIGH', 'Alta', [234, 88, 12]], ['MEDIUM', 'Média', [217, 119, 6]], ['LOW', 'Baixa', [100, 116, 139]]];
  const most = Math.max(1, ...levels.map(([key]) => severity[key] ?? 0));
  y = pdf.ensure(y, levels.length * 7 + 4);
  const { doc } = pdf;
  for (const [key, label, color] of levels) {
    const value = severity[key] ?? 0;
    doc.setFont(pdf.font, 'normal').setFontSize(9).setTextColor(...TEXT).text(label, MARGIN, y + 3.4);
    pdf.bar(MARGIN + 30, y + 0.6, pdf.width - 60, value / most, color, 3.6);
    doc.setFont(pdf.font, 'bold').text(value.toLocaleString('pt-BR'), pdf.W - MARGIN, y + 3.4, { align: 'right' });
    y += 7;
  }
  y += 4;

  if (report.passengers) {
    y = pdf.section('Canais do passageiro (QR do veículo)', y);
    y = pdf.table({ startY: y, head: [['Indicador', 'No período']], body: passengerLines(report.passengers), columnStyles: { 0: { cellWidth: 140 }, 1: { fontStyle: 'bold' } } });
  }

  y = pdf.section(`Por veículo (${rows.length.toLocaleString('pt-BR')})`, y);
  pdf.table({
    startY: y,
    head: [VEHICLE_COLUMNS],
    body: rows.map(vehicleCells),
    styles: { fontSize: 7.4, cellPadding: { top: 1.5, bottom: 1.5, left: 1.8, right: 1.8 } },
    columnStyles: { 0: { fontStyle: 'bold' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' }, 10: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.section !== 'body' || data.column.index !== 5) return;
      const status = rows[data.row.index]?.status;
      if (status === 'BLOQUEADO') data.cell.styles.textColor = DANGER;
      else if (status === 'ATENCAO') data.cell.styles.textColor = WARN;
      else data.cell.styles.textColor = GOOD;
      data.cell.styles.fontStyle = 'bold';
    },
  });

  pdf.save(reportFileName(report, 'pdf'), { title: `Relatório de inspeções · ${describePeriod(report.period)}`, company: context.companyName, generatedBy: context.generatedBy });
}
