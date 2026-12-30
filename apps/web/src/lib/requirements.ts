// ─── Matriz de requisitos legais e contratuais (G01) ─────────────────────────────────────────

import { formatDateTime } from './checklist-pdf';
import { dayBr } from './electromechanical';
import { DANGER, GOOD, MUTED, WARN, createPdf } from './pdf-kit';
import { downloadTable } from './excel-kit';

export type RequirementKind = 'LEGAL' | 'CONTRATUAL';
export type RequirementScope = 'EMPRESA' | 'VEICULO' | 'MOTORISTA';
export type RequirementIndicator = 'ELETROMECANICA' | 'CHECKLIST' | 'MANUTENCAO' | 'TREINAMENTOS';
export type CheckResult = 'ATENDE' | 'PARCIAL' | 'NAO_ATENDE';
export type ScheduleState = 'ATRASADA' | 'VENCE_EM_BREVE' | 'EM_DIA';

export interface IndicatorReading {
  indicator: RequirementIndicator;
  level: 'OK' | 'ALERTA' | 'FALHA' | 'SEM_DADOS';
  text: string;
}

export interface OpenAction {
  id: string;
  result: CheckResult;
  checkedAt: string;
  actionPlan: string;
  actionOwner: string | null;
  actionDueAt: string | null;
  overdue: boolean;
}

export interface Requirement {
  id: string;
  kind: RequirementKind;
  title: string;
  source: string;
  description: string | null;
  scope: RequirementScope;
  responsible: string;
  frequencyDays: number;
  evidence: string | null;
  indicator: RequirementIndicator | null;
  unitId: string | null;
  unit: { id: string; name: string; client: string | null } | null;
  nextCheckAt: string;
  lastCheckAt: string | null;
  lastResult: CheckResult | null;
  schedule: { state: ScheduleState; nextCheckAt: string; daysLeft: number };
  warnDays: number;
  canEdit: boolean;
  indicatorReading: IndicatorReading | null;
  lastCheck?: { id: string; checkedAt: string; result: CheckResult; byName: string | null; evidenceRef: string | null; evidenceCount: number; notes: string | null } | null;
  openActions?: OpenAction[];
}

export interface RequirementCheck {
  id: string;
  checkedAt: string;
  result: CheckResult;
  notes: string | null;
  evidenceUrls: string[];
  evidenceRef: string | null;
  indicatorText: string | null;
  actionPlan: string | null;
  actionOwner: string | null;
  actionDueAt: string | null;
  actionDoneAt: string | null;
  actionDoneNote: string | null;
  actionDoneBy: string | null;
  actionOverdue: boolean;
  byName: string | null;
  createdAt: string;
}

export interface RequirementSummary {
  total: number;
  atende: number;
  parcial: number;
  naoAtende: number;
  naoVerificado: number;
  atrasadas: number;
  venceEmBreve: number;
  acoesAbertas: number;
  acoesAtrasadas: number;
}

export interface RequirementMatrix {
  warnDays: number;
  summary: RequirementSummary;
  items: Requirement[];
}

export const KIND_LABEL: Record<RequirementKind, string> = { LEGAL: 'Legal', CONTRATUAL: 'Contratual' };
export const SCOPE_LABEL: Record<RequirementScope, string> = { EMPRESA: 'Empresa', VEICULO: 'Veículos', MOTORISTA: 'Motoristas' };
export const INDICATOR_LABEL: Record<RequirementIndicator, string> = {
  ELETROMECANICA: 'Inspeção eletromecânica',
  CHECKLIST: 'Checklist diário',
  MANUTENCAO: 'Manutenção preventiva',
  TREINAMENTOS: 'Integração e treinamentos',
};

export const RESULT_INFO: Record<CheckResult | 'NONE', { label: string; badge: string }> = {
  ATENDE: { label: 'Atende', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  PARCIAL: { label: 'Atende parcialmente', badge: 'border-amber-200 bg-amber-50 text-amber-900' },
  NAO_ATENDE: { label: 'Não atende', badge: 'border-rose-200 bg-rose-50 text-rose-800' },
  NONE: { label: 'Não verificado', badge: 'border-slate-200 bg-white text-slate-600' },
};

export const LEVEL_STYLE: Record<IndicatorReading['level'], string> = {
  OK: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  ALERTA: 'border-amber-200 bg-amber-50 text-amber-950',
  FALHA: 'border-rose-200 bg-rose-50 text-rose-900',
  SEM_DADOS: 'border-slate-200 bg-slate-50 text-slate-700',
};

/** Periodicidades mais usadas (dias). */
export const FREQUENCY_OPTIONS: { days: number; label: string }[] = [
  { days: 30, label: 'Mensal' },
  { days: 90, label: 'Trimestral' },
  { days: 180, label: 'Semestral' },
  { days: 365, label: 'Anual' },
];

export function frequencyText(days: number): string {
  return FREQUENCY_OPTIONS.find((o) => o.days === days)?.label ?? `A cada ${days} dias`;
}

/** "Verificar até 10/01/2027", "Atrasada há 3 dias", "Vence hoje"; sem verificação: "1ª verificação ...". */
export function scheduleText(r: Pick<Requirement, 'schedule' | 'lastResult'>): string {
  const { state, daysLeft, nextCheckAt } = r.schedule;
  const prefix = r.lastResult ? 'Próxima verificação' : '1ª verificação';
  if (state === 'ATRASADA') return `${prefix} atrasada há ${-daysLeft} ${daysLeft === -1 ? 'dia' : 'dias'} (${dayBr(nextCheckAt)})`;
  if (daysLeft === 0) return `${prefix}: hoje`;
  if (state === 'VENCE_EM_BREVE') return `${prefix} em ${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'} (${dayBr(nextCheckAt)})`;
  return `${prefix}: ${dayBr(nextCheckAt)}`;
}

export const SCHEDULE_STYLE: Record<ScheduleState, string> = {
  ATRASADA: 'text-rose-700 font-semibold',
  VENCE_EM_BREVE: 'text-amber-800 font-medium',
  EM_DIA: 'text-slate-600',
};

// ─── Exportação (relatório para a auditoria) ───────────────────────────────────────────────

export interface MatrixContext {
  companyName?: string | null;
  generatedBy?: string | null;
  /** Filtro aplicado na tela (ex.: "Contrato: Mina Norte"). */
  filterText?: string | null;
}

export const MATRIX_COLUMNS = [
  'Requisito', 'Tipo', 'Fonte', 'Contrato', 'Aplica-se a', 'Responsável', 'Periodicidade', 'Evidência esperada',
  'Última verificação', 'Resultado', 'Próxima verificação', 'Indicador do sistema', 'Ações abertas',
];

export function matrixCells(r: Requirement): string[] {
  const actions = r.openActions ?? [];
  return [
    r.title,
    KIND_LABEL[r.kind],
    r.source,
    r.unit?.name ?? 'Empresa toda',
    SCOPE_LABEL[r.scope],
    r.responsible,
    frequencyText(r.frequencyDays),
    r.evidence ?? '',
    r.lastCheck ? `${dayBr(r.lastCheck.checkedAt)}${r.lastCheck.byName ? ` (${r.lastCheck.byName})` : ''}` : 'Não verificado',
    RESULT_INFO[r.lastResult ?? 'NONE'].label,
    `${dayBr(r.schedule.nextCheckAt)}${r.schedule.state === 'ATRASADA' ? ' (atrasada)' : ''}`,
    r.indicatorReading ? r.indicatorReading.text : '',
    actions.length
      ? actions.map((a) => `${a.actionPlan} (${a.actionOwner ?? 'sem responsável'}, até ${dayBr(a.actionDueAt)}${a.overdue ? ', atrasada' : ''})`).join(' | ')
      : '',
  ];
}

function fileName(extension: string): string {
  return `matriz-requisitos-${new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })}.${extension}`;
}

function summaryLines(s: RequirementSummary): [string, string | number][] {
  return [
    ['Requisitos na matriz', s.total],
    ['Atendem', s.atende],
    ['Atendem parcialmente', s.parcial],
    ['Não atendem', s.naoAtende],
    ['Ainda não verificados', s.naoVerificado],
    ['Verificações atrasadas', s.atrasadas],
    ['Ações corretivas abertas', s.acoesAbertas],
    ['Ações corretivas atrasadas', s.acoesAtrasadas],
  ];
}

/** Planilha (.xlsx): resumo do atendimento, a matriz completa e as ações corretivas abertas. */
export async function downloadMatrixXlsx(items: Requirement[], summary: RequirementSummary, context: MatrixContext = {}) {
  const actions = items.flatMap((r) => (r.openActions ?? []).map((a) => [r.title, RESULT_INFO[a.result].label, dayBr(a.checkedAt), a.actionPlan, a.actionOwner ?? '', dayBr(a.actionDueAt), a.overdue ? 'Atrasada' : 'No prazo']));
  await downloadTable(fileName('xlsx'), [
    { name: 'Resumo', title: 'Matriz de requisitos legais e contratuais', rows: [['Situação do atendimento', 'Quantidade'], ...summaryLines(summary)] },
    { name: 'Matriz', title: `Matriz (${items.length})`, rows: [MATRIX_COLUMNS, ...items.map(matrixCells)] },
    { name: 'Ações abertas', title: `Ações corretivas abertas (${actions.length})`, rows: [['Requisito', 'Resultado', 'Verificado em', 'Ação', 'Responsável', 'Prazo', 'Situação'], ...actions] },
  ], { subtitle: context.filterText || 'Todos os requisitos', companyName: context.companyName, generatedBy: context.generatedBy });
}

/** PDF da matriz: capa com o atendimento, o resumo, a matriz e as ações corretivas abertas. */
export async function downloadMatrixPdf(items: Requirement[], summary: RequirementSummary, context: MatrixContext = {}) {
  const pdf = await createPdf('landscape');
  const checked = summary.total - summary.naoVerificado;
  const rate = checked ? Math.round((summary.atende / checked) * 100) : null;
  pdf.cover({
    kind: 'G01 · Cumprimento de requisitos',
    title: 'Matriz de requisitos legais e contratuais',
    subtitle: context.filterText || 'Todos os requisitos',
    highlights: [
      { label: 'Requisitos na matriz', value: String(summary.total) },
      { label: 'Atendem (dos verificados)', value: rate == null ? '—' : `${rate}%`, tone: rate == null ? 'neutral' : rate >= 90 ? 'good' : rate >= 70 ? 'warn' : 'bad' },
      { label: 'Verificações atrasadas', value: String(summary.atrasadas), tone: summary.atrasadas ? 'bad' : 'good' },
      { label: 'Ações corretivas abertas', value: String(summary.acoesAbertas), tone: summary.acoesAtrasadas ? 'bad' : summary.acoesAbertas ? 'warn' : 'good' },
    ],
    meta: [['Empresa', context.companyName], ['Filtro', context.filterText], ['Gerado em', formatDateTime(new Date().toISOString())], ['Gerado por', context.generatedBy]],
  });

  let y = pdf.kpis([
    { label: 'Atendem', value: String(summary.atende), tone: 'good' },
    { label: 'Atendem parcialmente', value: String(summary.parcial), tone: summary.parcial ? 'warn' : 'neutral' },
    { label: 'Não atendem', value: String(summary.naoAtende), tone: summary.naoAtende ? 'bad' : 'neutral' },
    { label: 'Ainda não verificados', value: String(summary.naoVerificado) },
    { label: 'Verificações atrasadas', value: String(summary.atrasadas), tone: summary.atrasadas ? 'bad' : 'neutral' },
  ], pdf.newPage());

  // Sem a coluna de ações (vão na tabela própria, abaixo) para caber na largura da página.
  y = pdf.section(`Matriz (${items.length})`, y);
  const resultColumn = MATRIX_COLUMNS.indexOf('Resultado');
  y = pdf.table({
    startY: y,
    head: [MATRIX_COLUMNS.slice(0, -1)],
    body: items.map((r) => matrixCells(r).slice(0, -1)),
    styles: { fontSize: 6.6, cellPadding: { top: 1.4, bottom: 1.4, left: 1.4, right: 1.4 }, valign: 'top' },
    headStyles: { fontSize: 6.8 },
    columnStyles: { 0: { cellWidth: 34, fontStyle: 'bold' }, 2: { cellWidth: 32 }, 7: { cellWidth: 30 }, 11: { cellWidth: 34 } },
    didParseCell: (data) => {
      if (data.section !== 'body' || data.column.index !== resultColumn) return;
      const result = items[data.row.index]?.lastResult;
      data.cell.styles.fontStyle = 'bold';
      data.cell.styles.textColor = result === 'ATENDE' ? GOOD : result === 'PARCIAL' ? WARN : result === 'NAO_ATENDE' ? DANGER : MUTED;
    },
  });

  const actions = items.flatMap((r) => (r.openActions ?? []).map((a) => ({ overdue: a.overdue, row: [r.title, RESULT_INFO[a.result].label, dayBr(a.checkedAt), a.actionPlan, a.actionOwner ?? '', `${dayBr(a.actionDueAt)}${a.overdue ? ' (atrasada)' : ''}`] })));
  y = pdf.section(`Ações corretivas abertas (${actions.length})`, y);
  if (actions.length) {
    pdf.table({
      startY: y,
      head: [['Requisito', 'Resultado', 'Verificado em', 'Ação', 'Responsável', 'Prazo']],
      body: actions.map((a) => a.row),
      styles: { fontSize: 7.6 },
      columnStyles: { 0: { fontStyle: 'bold' } },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 5 && actions[data.row.index]?.overdue) {
          data.cell.styles.textColor = DANGER;
          data.cell.styles.fontStyle = 'bold';
        }
      },
    });
  } else {
    pdf.paragraph('Nenhuma ação corretiva aberta.', y, { color: MUTED, style: 'italic' });
  }

  pdf.save(fileName('pdf'), { title: 'Matriz de requisitos legais e contratuais', company: context.companyName, generatedBy: context.generatedBy });
}
