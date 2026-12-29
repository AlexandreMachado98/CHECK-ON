// ─── Matriz de requisitos legais e contratuais (G01) ─────────────────────────────────────────

import { formatDateTime } from './checklist-pdf';
import { dayBr } from './electromechanical';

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
  /** Filtro aplicado na tela (ex.: "Frente: Contrato Norte"). */
  filterText?: string | null;
}

export const MATRIX_COLUMNS = [
  'Requisito', 'Tipo', 'Fonte', 'Frente', 'Aplica-se a', 'Responsável', 'Periodicidade', 'Evidência esperada',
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

function saveFile(content: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function summaryLines(s: RequirementSummary): [string, string][] {
  return [
    ['Requisitos na matriz', String(s.total)],
    ['Atendem', String(s.atende)],
    ['Atendem parcialmente', String(s.parcial)],
    ['Não atendem', String(s.naoAtende)],
    ['Ainda não verificados', String(s.naoVerificado)],
    ['Verificações atrasadas', String(s.atrasadas)],
    ['Ações corretivas abertas', `${s.acoesAbertas}${s.acoesAtrasadas ? ` (${s.acoesAtrasadas} atrasadas)` : ''}`],
  ];
}

export function matrixCsv(items: Requirement[], summary: RequirementSummary, context: MatrixContext = {}): string {
  const escape = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const line = (cells: string[]) => cells.map(escape).join(';');
  const header = [
    line(['Matriz de requisitos legais e contratuais']),
    line([[context.companyName, context.filterText].filter(Boolean).join(' · ')]),
    line([`Gerado em ${formatDateTime(new Date().toISOString())}${context.generatedBy ? ` por ${context.generatedBy}` : ''}`]),
    ...summaryLines(summary).map(line),
    '',
  ];
  return '\ufeff' + [...header, line(MATRIX_COLUMNS), ...items.map((r) => line(matrixCells(r)))].join('\r\n') + '\r\n';
}

export function downloadMatrixCsv(items: Requirement[], summary: RequirementSummary, context: MatrixContext = {}) {
  saveFile(matrixCsv(items, summary, context), 'text/csv;charset=utf-8', fileName('csv'));
}

const BRAND: [number, number, number] = [5, 150, 105];
const TEXT: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const MARGIN = 10;

/** PDF da matriz: resumo do atendimento, a matriz e as ações corretivas abertas. */
export async function downloadMatrixPdf(items: Requirement[], summary: RequirementSummary, context: MatrixContext = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? MARGIN;

  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Matriz de requisitos legais e contratuais', MARGIN, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text([context.companyName, context.filterText || 'Todos os requisitos'].filter(Boolean).join(' · '), MARGIN, 17);

  autoTable(doc, {
    startY: 28,
    head: [['Situação do atendimento', 'Quantidade']],
    body: summaryLines(summary),
    theme: 'grid',
    styles: { fontSize: 9, textColor: TEXT },
    headStyles: { fillColor: [241, 245, 249], textColor: TEXT, fontStyle: 'bold' },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70 } },
    tableWidth: 120,
    margin: { left: MARGIN, right: MARGIN },
  });

  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Matriz (${items.length})`, MARGIN, lastY() + 9);
  // Sem a coluna de ações (vão na tabela própria, abaixo) para caber na largura da página.
  autoTable(doc, {
    startY: lastY() + 12,
    head: [MATRIX_COLUMNS.slice(0, -1)],
    body: items.map((r) => matrixCells(r).slice(0, -1)),
    theme: 'striped',
    styles: { fontSize: 6.5, textColor: TEXT, cellPadding: 1.2, overflow: 'linebreak' },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 34 }, 2: { cellWidth: 32 }, 7: { cellWidth: 30 }, 11: { cellWidth: 34 } },
    margin: { left: MARGIN, right: MARGIN },
  });

  const actions = items.flatMap((r) => (r.openActions ?? []).map((a) => [r.title, RESULT_INFO[a.result].label, dayBr(a.checkedAt), a.actionPlan, a.actionOwner ?? '', `${dayBr(a.actionDueAt)}${a.overdue ? ' (atrasada)' : ''}`]));
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Ações corretivas abertas (${actions.length})`, MARGIN, lastY() + 9);
  if (actions.length) {
    autoTable(doc, {
      startY: lastY() + 12,
      head: [['Requisito', 'Resultado', 'Verificado em', 'Ação', 'Responsável', 'Prazo']],
      body: actions,
      theme: 'striped',
      styles: { fontSize: 7.5, textColor: TEXT, cellPadding: 1.5 },
      headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: MARGIN, right: MARGIN },
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Nenhuma ação corretiva aberta.', MARGIN, lastY() + 15);
  }

  const pages = doc.getNumberOfPages();
  const footer = `Gerado em ${formatDateTime(new Date().toISOString())}${context.generatedBy ? ` por ${context.generatedBy}` : ''} · CHECK-ON`;
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(footer, MARGIN, pageHeight - 6);
    doc.text(`Página ${page} de ${pages}`, pageWidth - MARGIN, pageHeight - 6, { align: 'right' });
  }
  doc.save(fileName('pdf'));
}
