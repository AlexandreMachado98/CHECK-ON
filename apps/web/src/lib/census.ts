// ─── Censo de Diversidade e Inclusão (portal) ───────────────────────────────
//
// Tipos, rótulos, leitura do CSV do questionário (Papa Parse: com ou sem BOM, ";" ou ",", aspas) e textos de
// divulgação. O "|" separa as alternativas. Os resultados vêm sempre consolidados da API (grupos pequenos ocultos).

import { endDay } from './esg';
import Papa from 'papaparse';
import { csvReadMessage } from './esg-import';

export type QuestionType = 'UNICA' | 'MULTIPLA' | 'TEXTO';
export const QUESTION_TYPES: Record<QuestionType, string> = { UNICA: 'Resposta única', MULTIPLA: 'Múltipla escolha', TEXTO: 'Texto livre' };
export const PREFER_NOT = 'Prefiro não responder';
export const CENSUS_STATUS: Record<string, { label: string; badge: string }> = {
  DRAFT: { label: 'Rascunho', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  PUBLISHED: { label: 'Publicado', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CLOSED: { label: 'Encerrado', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
};
export const EVIDENCE_KINDS: Record<string, string> = {
  COMUNICADO: 'Comunicado interno', ARTE: 'Arte de divulgação', CAMPANHA: 'Registro de campanha', ATA: 'Ata de reunião',
  APROVACAO: 'Registro de aprovação', EXECUCAO: 'Comprovante de execução de plano de ação', OUTRO: 'Outro',
};
export const PRIORITIES: Record<string, string> = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' };
export const ACTION_STATUS: Record<string, { label: string; badge: string }> = {
  RASCUNHO: { label: 'Rascunho (sugestão)', badge: 'bg-white text-slate-600 border-dashed border-slate-300' },
  PLANEJADO: { label: 'Planejado', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  EM_ANDAMENTO: { label: 'Em andamento', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  CONCLUIDO: { label: 'Concluído', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CANCELADO: { label: 'Cancelado', badge: 'bg-slate-50 text-slate-500 border-slate-200' },
};
/** Template padrão de nome do modelo inicial (o conteúdo vem do CSV enviado pela empresa). */
export const DEFAULT_TITLE = 'Censo de Diversidade e Inclusão – VISTEC 2027';

export interface CensusQuestion { id?: string; externalId: string; section: string; order: number; text: string; type: QuestionType; options: string[]; required: boolean; indicator: string | null }
export interface Census {
  id: string; title: string; description: string | null; referenceYear: number; unitName: string | null; startsAt: string | null; endsAt: string | null;
  eligibleCount: number | null; status: string; version: number; publicToken: string; privacyNotice: string | null; minGroupSize: number; retentionMonths: number | null;
  dpoName: string | null; dpoRole: string | null; dpoNotes: string | null; dpoApprovedAt: string | null; dpoValid: boolean;
  analystName: string | null; analysisSummary: string | null; validatedByName: string | null; validationRole: string | null; validationDecision: string | null; validatedAt: string | null;
  responsesPurgedAt: string | null; createdByName: string | null; publishedAt: string | null; closedAt: string | null; createdAt: string;
  responses: number; questions: number;
}
export interface CensusDetail extends Omit<Census, 'questions'> { questions: CensusQuestion[]; versions: { version: number; createdAt: string }[]; defaultPrivacyNotice: string }

export type DistItem = { label: string; count: number | null; pct: number | null; suppressed: boolean };
export type Distribution = { respondents: number; valid: number; abstentions: number; multi: boolean; insufficient: boolean; items: DistItem[] };
export type Rate = { numerator: number | null; valid: number; abstentions: number; respondents: number; pct: number | null; insufficient: boolean; suppressed?: boolean };
export interface CensusResults {
  censusId: string; title: string; referenceYear: number; unitName: string | null; k: number; generatedAt: string; fromSnapshot: boolean;
  responses: number; eligible: number | null; insufficient: boolean;
  participation: { responses: number; eligible: number | null; pct: number | null; kind: 'ESTIMADA'; note: string };
  indicators: Record<'inclusion' | 'equality' | 'discrimination' | 'channels' | 'channelsPartial' | 'pcd', Rate | null>;
  diversity: Record<'gender' | 'age' | 'race' | 'pcd' | 'education' | 'area' | 'leadership', Distribution | null>;
  leadership: { leaders: number | null; gender: Distribution | null; race: Distribution | null; pcd: Distribution | null } | null;
  suggestions: Distribution | null;
  questions: { id: string; externalId: string; section: string; text: string; type: QuestionType; indicator: string | null; comments: number; texts: string[] | null; dist: Distribution | null }[];
}
export type HistoryPoint = { key: string; censusId: string; title: string; year: number; unit: string | null; value: number | null; comparable: boolean; diffPP: number | null; note: string | null };
export interface CensusHistory {
  applications: { censusId: string; title: string; year: number; unit: string | null; responses: number; eligible: number | null; k: number }[];
  participation: HistoryPoint[]; inclusion: HistoryPoint[]; equality: HistoryPoint[]; discrimination: HistoryPoint[]; channels: HistoryPoint[]; pcd: HistoryPoint[];
  gender: { label: string; points: HistoryPoint[] }[]; race: { label: string; points: HistoryPoint[] }[];
}

export const pctText = (v: number | null | undefined) => (v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
export const ppText = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.`);
export function dayBr(iso?: string | null) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function censusUrl(token: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/c/${token}`;
}

/** Comunicado padrão com link, empresa e prazo inseridos automaticamente. */
export function announcement(c: { title: string; publicToken: string; endsAt: string | null }, companyName: string) {
  const deadline = c.endsAt ? `\n\nParticipe até ${dayBr(endDay(c.endsAt))}.` : '';
  return `*Censo de Diversidade e Inclusão – ${companyName}*

Queremos conhecer melhor nossos colaboradores e construir um ambiente de trabalho cada vez mais respeitoso, inclusivo e igualitário.

Por isso, convidamos você a participar do nosso Censo de Diversidade e Inclusão.

A pesquisa é rápida, voluntária e anônima. Os resultados serão utilizados de forma consolidada para identificar oportunidades de melhoria e fortalecer nossas ações sociais.

Sua participação é muito importante!

Acesse o link ou escaneie o QR Code para participar: ${censusUrl(c.publicToken)}${deadline}`;
}
export const plainAnnouncement = (text: string) => text.replace(/\*/g, '');

// ── Leitura do CSV ─────────────────────────────────────────────────────────

export type DraftQuestion = CensusQuestion & { uid: string; line: number | null };
export type ImportIssue = { line: number | null; message: string };
export const TEMPLATE_HEADER = ['pergunta_id', 'secao', 'ordem', 'pergunta', 'tipo', 'opcoes', 'obrigatoria', 'indicador'];
export const TEMPLATE_ROWS: string[][] = [
  TEMPLATE_HEADER,
  ['CD01', '(seção)', '1', '(texto da pergunta)', 'unica', '(alternativa 1)|(alternativa 2)|Prefiro não responder', 'nao', '(indicador relacionado)'],
  ['CD02', '(seção)', '2', '(pergunta de múltipla escolha)', 'multipla', '(alternativa 1)|(alternativa 2)|(alternativa 3)', 'nao', '(indicador relacionado)'],
];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const headerKey = (h: string) => plain(h.replace(/^\uFEFF/, '')).replace(/[\s-]+/g, '_');
let seq = 0;
export const newUid = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

export async function readCsvText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  return text.replace(/^\uFEFF/, '');
}

export function parseType(cell: string): QuestionType | null {
  const k = plain(cell);
  if (!k || k.includes('unica') || k === 'single' || k.includes('simples')) return 'UNICA';
  if (k.includes('multipla') || k.includes('multi') || k === 'multiple') return 'MULTIPLA';
  if (k.includes('texto') || k.includes('aberta') || k === 'text') return 'TEXTO';
  return null;
}

export function parseRequired(cell: string): boolean | null {
  const k = plain(cell);
  if (['sim', 's', 'true', 'verdadeiro', '1', 'x', 'yes', 'obrigatoria', 'obrigatorio'].includes(k)) return true;
  if (['', 'nao', 'n', 'false', 'falso', '0', 'no', 'opcional'].includes(k)) return false;
  return null;
}

export const splitOptions = (cell: string) => cell.split('|').map((o) => o.trim()).filter(Boolean);

export function parseCensusCsv(text: string): { questions: DraftQuestion[]; errors: ImportIssue[]; warnings: ImportIssue[] } {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  if (!text.trim()) return { questions: [], errors: [{ line: null, message: 'O arquivo está vazio.' }], warnings };
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', delimitersToGuess: [';', ',', '\t'], transformHeader: headerKey });
  for (const e of parsed.errors.slice(0, 20)) {
    const msg = csvReadMessage(e);
    if (msg) errors.push({ line: e.row != null ? e.row + 2 : null, message: `Leitura do arquivo: ${msg}` });
  }
  const fields = parsed.meta.fields ?? [];
  const missing = ['pergunta_id', 'pergunta'].filter((f) => !fields.includes(f));
  if (missing.length) {
    errors.push({ line: 1, message: `Faltam colunas no cabeçalho: ${missing.join(', ')}. Baixe o modelo CSV para ver o formato.` });
    return { questions: [], errors, warnings };
  }
  const questions: DraftQuestion[] = parsed.data.map((row, i) => {
    const line = i + 2;
    const get = (k: string) => (row[k] ?? '').toString().trim();
    const type = parseType(get('tipo'));
    if (!type) errors.push({ line, message: `tipo "${get('tipo')}" não reconhecido (use única, múltipla ou texto).` });
    const req = parseRequired(get('obrigatoria'));
    if (req === null) errors.push({ line, message: `obrigatoria "${get('obrigatoria')}" não reconhecida (use sim ou não).` });
    const order = Number(get('ordem').replace(',', '.'));
    const options = splitOptions(get('opcoes'));
    if (type !== 'TEXTO' && !options.some((o) => plain(o) === plain(PREFER_NOT))) warnings.push({ line, message: `${get('pergunta_id')}: "${PREFER_NOT}" será acrescentada (todas as perguntas pessoais são opcionais).` });
    return {
      uid: newUid(), line, externalId: get('pergunta_id'), section: get('secao') || 'Geral', order: Number.isFinite(order) && get('ordem') ? order : i + 1,
      text: get('pergunta'), type: type ?? 'UNICA', options, required: !!req, indicator: get('indicador') || null,
    };
  });
  return { questions: questions.sort((a, b) => a.order - b.order || (a.line ?? 0) - (b.line ?? 0)), errors, warnings };
}

export function draftProblems(questions: DraftQuestion[]): ImportIssue[] {
  const out: ImportIssue[] = [];
  const ids = new Map<string, number>();
  if (!questions.length) out.push({ line: null, message: 'Nenhuma pergunta.' });
  for (const q of questions) {
    const label = `Pergunta ${q.externalId || '(sem id)'}`;
    if (!q.externalId.trim()) out.push({ line: q.line, message: 'Pergunta sem pergunta_id.' });
    ids.set(q.externalId.trim(), (ids.get(q.externalId.trim()) ?? 0) + 1);
    if (q.text.trim().length < 3) out.push({ line: q.line, message: `${label}: texto vazio.` });
    if (q.type !== 'TEXTO') {
      const opts = q.options.map((o) => o.trim()).filter(Boolean);
      if (opts.filter((o) => plain(o) !== plain(PREFER_NOT)).length < 2) out.push({ line: q.line, message: `${label}: informe pelo menos duas alternativas.` });
      if (new Set(opts.map(plain)).size !== opts.length) out.push({ line: q.line, message: `${label}: alternativa repetida.` });
    }
  }
  for (const [id, n] of ids) if (id && n > 1) out.push({ line: null, message: `pergunta_id ${id} repetido (${n} vezes).` });
  return out;
}

/** Oportunidades de melhoria a partir dos indicadores (só com dados suficientes; nada inventado). */
export function opportunities(r: CensusResults): string[] {
  const out: string[] = [];
  const v = (x: Rate | null) => (x && !x.insufficient && !x.suppressed ? x.pct : null);
  const i = r.indicators;
  if (v(i.inclusion) != null && v(i.inclusion)! < 80) out.push(`Percepção de respeito e inclusão em ${pctText(v(i.inclusion))}.`);
  if (v(i.equality) != null && v(i.equality)! < 80) out.push(`Percepção de igualdade de oportunidades em ${pctText(v(i.equality))}.`);
  if (v(i.discrimination) != null && v(i.discrimination)! > 0) out.push(`${pctText(v(i.discrimination))} relataram ter sofrido ou presenciado preconceito ou discriminação (relatos, não ocorrências comprovadas).`);
  if (v(i.channels) != null && v(i.channels)! < 90) out.push(`${pctText(v(i.channels))} conhecem os canais de denúncia${v(i.channelsPartial) != null ? ` (${pctText(v(i.channelsPartial))} parcialmente)` : ''}.`);
  if (r.participation.pct != null && r.participation.pct < 60) out.push(`Participação estimada em ${pctText(r.participation.pct)} dos elegíveis.`);
  return out;
}

