/** Tipos e rótulos da Materialidade ESG (portal). */

export type Pillar = 'AMBIENTAL' | 'SOCIAL' | 'GOVERNANCA';
export const PILLARS: Record<Pillar, string> = { AMBIENTAL: 'Ambiental', SOCIAL: 'Social', GOVERNANCA: 'Governança' };
/** Cores dos pilares (matriz e etiquetas), com contraste no fundo branco. */
export const PILLAR_COLORS: Record<Pillar, { dot: string; badge: string }> = {
  AMBIENTAL: { dot: '#059669', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  SOCIAL: { dot: '#2563eb', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
  GOVERNANCA: { dot: '#9333ea', badge: 'bg-purple-50 text-purple-800 border-purple-200' },
};

export type MaterialityStatus = 'AMBAS' | 'IMPACTO' | 'FINANCEIRA' | 'ABAIXO' | 'PENDENTE';
export const STATUS_LABELS: Record<MaterialityStatus, string> = {
  AMBAS: 'Material nas duas dimensões',
  IMPACTO: 'Material por impacto',
  FINANCEIRA: 'Material financeiramente',
  ABAIXO: 'Abaixo dos limites definidos',
  PENDENTE: 'Pendente de avaliação',
};
export const STATUS_BADGES: Record<MaterialityStatus, string> = {
  AMBAS: 'bg-rose-50 text-rose-800 border-rose-200',
  IMPACTO: 'bg-amber-50 text-amber-800 border-amber-200',
  FINANCEIRA: 'bg-sky-50 text-sky-800 border-sky-200',
  ABAIXO: 'bg-slate-50 text-slate-700 border-slate-200',
  PENDENTE: 'bg-white text-slate-500 border-dashed border-slate-300',
};

export const SURVEY_STATUS: Record<string, { label: string; badge: string }> = {
  DRAFT: { label: 'Rascunho', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  PUBLISHED: { label: 'Publicado', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CLOSED: { label: 'Encerrado', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const CONSULTATION_METHODS: Record<string, string> = {
  ATA: 'Ata de reunião',
  AUDITORIA: 'Auditoria',
  REQUISITO_CONTRATUAL: 'Requisito contratual',
  ENTREVISTA: 'Entrevista',
  DOCUMENTO: 'Documento',
  CENSO: 'Censo de diversidade e inclusão',
  OUTRO: 'Outro',
};

export const ACTION_STATUS: Record<string, { label: string; badge: string }> = {
  SUGERIDO: { label: 'Sugestão', badge: 'bg-white text-violet-800 border-dashed border-violet-300' },
  DESCARTADO: { label: 'Descartada', badge: 'bg-slate-50 text-slate-500 border-slate-200' },
  PLANEJADO: { label: 'Planejado', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  EM_ANDAMENTO: { label: 'Em andamento', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  CONCLUIDO: { label: 'Concluído', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export const PRIORITIES: Record<string, { label: string; badge: string }> = {
  ALTA: { label: 'Prioridade alta', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  MEDIA: { label: 'Prioridade média', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  BAIXA: { label: 'Prioridade baixa', badge: 'bg-slate-50 text-slate-600 border-slate-200' },
};

export interface EsgGroup { id: string; name: string; active: boolean; weight: number; keywords: string | null; order: number }
export interface EsgTopic {
  id: string; code: string; name: string; description: string | null; pillar: Pillar; groupIds: string[];
  impactScore: number | null; financialScore: number | null; classification: string | null; referenceYear: number;
}
export interface SurveyGroupConfig { groupId: string; topicIds: string[]; focus?: string | null; sourceId?: string | null; include?: boolean; label?: string | null }
export interface EsgSurvey {
  id: string; title: string; description: string | null; referenceYear: number; unitName: string | null; status: string;
  anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean; startsAt: string | null; endsAt: string | null;
  config: SurveyGroupConfig[]; version: number; publicToken: string; createdByName: string | null; publishedAt: string | null; closedAt: string | null;
  createdAt: string; responses: number;
  /** TEMAS (públicos avaliam temas) ou PERGUNTAS (importado por CSV). */
  kind: 'TEMAS' | 'PERGUNTAS'; questions: number;
}
export interface DimensionStats { average: number | null; valid: number; na: number; band: string | null; material: boolean; insufficient: boolean }
export interface TopicResult {
  id: string; code: string; name: string; pillar: Pillar; managementImpact: number | null; managementFinancial: number | null; classification: string | null;
  impact: DimensionStats; financial: DimensionStats; status: MaterialityStatus;
}
export type Criticality = 'CRITICA' | 'ALTA';
export const CRITICALITY: Record<Criticality, { label: string; badge: string }> = {
  CRITICA: { label: 'Crítico', badge: 'bg-rose-600 text-white border-rose-600' },
  ALTA: { label: 'Alto', badge: 'bg-amber-100 text-amber-900 border-amber-300' },
};

/**
 * Criticidade do tema para pedir plano de ação (regra fixa, a partir da consulta):
 * Crítico = material nas duas dimensões ou nota na faixa mais alta (ex.: "Crítica", a partir de 4,5) em alguma;
 * Alto = material em uma dimensão. Abaixo do limite ou sem dados suficientes: não entra.
 */
export function criticalityOf(t: TopicResult, criticalFrom: number): { level: Criticality; reason: string; score: number } | null {
  if (t.status !== 'AMBAS' && t.status !== 'IMPACTO' && t.status !== 'FINANCEIRA') return null;
  const imp = t.impact.average ?? 0, fin = t.financial.average ?? 0;
  const top = Math.max(imp, fin);
  const parts = [`impacto ${score(t.impact.average)}`, `financeira ${score(t.financial.average)}`];
  if (t.status === 'AMBAS') return { level: 'CRITICA', reason: `Material nas duas dimensões (${parts.join(' · ')})`, score: 10 + imp + fin };
  if (top >= criticalFrom) return { level: 'CRITICA', reason: `Nota na faixa crítica: ${imp >= criticalFrom ? parts[0] : parts[1]}`, score: 5 + top };
  return { level: 'ALTA', reason: t.status === 'IMPACTO' ? `Material por impacto (${parts[0]})` : `Material financeiramente (${parts[1]})`, score: top };
}

/** Data de hoje (AAAA-MM-DD) no fuso do navegador. */
export const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** "AAAA-MM-DD" → "DD/MM/AAAA" sem passar por fuso horário. */
export const isoDayBr = (iso: string) => iso.split('-').reverse().join('/');

/** Mínimo recomendado de avaliações válidas por dimensão (abaixo disso o sistema avisa). */
export const RECOMMENDED_MIN = 3;

export interface EsgSettings { bands: { from: number; label: string }[]; materialityLimit: number; minValidAnswers: number; methodology: string | null; updatedByName: string | null; updatedAt: string | null }
export interface EsgResults { year: number; settings: EsgSettings; weights: { groupId: string; name: string; weight: number }[]; topics: TopicResult[] }

/** "4,67" (ou "—"). */
export function score(v: number | null | undefined): string {
  return v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 2 });
}

/** "4,67 · Alta (12)" ou "Dados insuficientes (2)". */
export function dimensionText(d: DimensionStats): string {
  if (d.insufficient) return `Dados insuficientes (${d.valid} válidas)`;
  return `${score(d.average)} · ${d.band ?? '—'} (${d.valid})`;
}

/** Endereço público do questionário (aberto no celular, sem login). */
export function surveyUrl(token: string, groupId?: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/q/${token}${groupId ? `?publico=${groupId}` : ''}`;
}

export function whatsappShare(title: string, token: string, groupId?: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${title}\nResponda pelo celular (leva poucos minutos): ${surveyUrl(token, groupId)}`)}`;
}

export const thisYear = () => new Date().getFullYear();

/**
 * Público interno (quem trabalha na empresa): no formulário a pessoa escolhe "Funcionário(a) da empresa" e depois o
 * grupo; os demais aparecem direto como relação com a empresa. Decidido pelo nome do público.
 */
const STAFF_WORDS = /motorista|colaborador|gestor|gestao|supervis|administrativ|operacional|funcionari|empregad|lideranc/;
export const isStaffGroup = (name: string) => STAFF_WORDS.test(name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
export const RELATION_HELP = 'Funcionários: o participante escolhe "Funcionário(a) da empresa" e depois o grupo. Externos: aparecem direto em "Qual a sua relação com a empresa?".';

/**
 * Prazo de encerramento ("até o fim do dia"): a API grava 23:59:59 de Brasília (02:59 UTC do dia seguinte).
 * Devolve o dia escolhido (AAAA-MM-DD) no horário de Brasília, para mostrar e para voltar ao formulário sem pular um dia.
 */
export function endDay(iso?: string | null): string {
  if (!iso) return '';
  return new Date(Date.parse(iso) - 3 * 3600_000).toISOString().slice(0, 10);
}

export function dayBr(iso?: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
