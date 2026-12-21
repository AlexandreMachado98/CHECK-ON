/**
 * Regras da materialidade ESG (funções puras, testáveis): consolidação das notas, classificação e sugestão
 * de temas por público. Quem decide a materialidade final é a gestão (validação registrada no sistema).
 */

export const PILLARS = { AMBIENTAL: 'Ambiental', SOCIAL: 'Social', GOVERNANCA: 'Governança' } as const;
export type Pillar = keyof typeof PILLARS;

export const SURVEY_STATUSES = ['DRAFT', 'PUBLISHED', 'CLOSED'] as const;
export const CONSULTATION_METHODS = {
  ATA: 'Ata de reunião',
  AUDITORIA: 'Auditoria',
  REQUISITO_CONTRATUAL: 'Requisito contratual',
  ENTREVISTA: 'Entrevista',
  DOCUMENTO: 'Documento',
  OUTRO: 'Outro',
} as const;
export const ACTION_STATUSES = { PLANEJADO: 'Planejado', EM_ANDAMENTO: 'Em andamento', CONCLUIDO: 'Concluído' } as const;

/** Escala das duas dimensões (NA = sem conhecimento para avaliar: não entra na média). */
export const SCALE = [
  { value: 1, label: 'Muito baixa' },
  { value: 2, label: 'Baixa' },
  { value: 3, label: 'Moderada' },
  { value: 4, label: 'Alta' },
  { value: 5, label: 'Crítica' },
] as const;

export type Band = { from: number; label: string };

/** Faixas iniciais: de 1 a <2 muito baixa; 2 a <3 baixa; 3 a <4 moderada; 4 a <4,5 alta; 4,5 a 5 crítica. */
export const DEFAULT_BANDS: Band[] = [
  { from: 1, label: 'Muito baixa' },
  { from: 2, label: 'Baixa' },
  { from: 3, label: 'Moderada' },
  { from: 4, label: 'Alta' },
  { from: 4.5, label: 'Crítica' },
];

/** Públicos iniciais (nenhum é obrigatório em questionário) e palavras para sugerir temas a cada um. */
export const DEFAULT_GROUPS: { name: string; keywords: string }[] = [
  { name: 'Motoristas e colaboradores operacionais', keywords: 'segurança dos motoristas, passageiros, acidente, manutenção preventiva, jornada, fadiga, sonolência, treinamento, condições de trabalho, saúde física, saúde mental, assédio, combustível' },
  { name: 'Gestores e supervisores', keywords: 'risco, custo, frota, renovação, compliance, contratual, ética, integridade, fornecedor, emissões, gases de efeito estufa, continuidade, segurança da informação, saúde e segurança ocupacional' },
  { name: 'Colaboradores administrativos', keywords: 'risco, custo, compliance, ética, integridade, fornecedor, emissões, continuidade, segurança da informação, saúde e segurança ocupacional' },
  { name: 'Fornecedores e prestadores de serviços', keywords: 'requisitos legais, ética, relações comerciais, resíduo, qualidade, direitos humanos, trabalhistas, responsabilidade ambiental' },
  { name: 'Passageiros', keywords: '' },
  { name: 'Clientes', keywords: '' },
  { name: 'Sindicatos e representantes dos trabalhadores', keywords: '' },
  { name: 'Comunidade', keywords: '' },
];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Temas sugeridos ao público: nome ou descrição com alguma das palavras dele. O gestor ajusta à vontade. */
export function suggestTopics(keywords: string | null | undefined, topics: { id: string; name: string; description?: string | null }[]): string[] {
  const words = (keywords ?? '').split(',').map((w) => plain(w.trim())).filter((w) => w.length >= 3);
  if (!words.length) return [];
  return topics.filter((t) => { const text = plain(`${t.name} ${t.description ?? ''}`); return words.some((w) => text.includes(w)); }).map((t) => t.id);
}

/** Faixa da média (null quando não há média). As faixas vão em ordem crescente de "from". */
export function bandOf(avg: number | null, bands: Band[]): string | null {
  if (avg == null) return null;
  const sorted = [...bands].sort((a, b) => a.from - b.from);
  let label: string | null = null;
  for (const b of sorted) if (avg >= b.from) label = b.label;
  return label ?? sorted[0]?.label ?? null;
}

/** Faixas válidas: começam em 1, crescentes, até 5, com nome. Devolve o problema ou null. */
export function bandsProblem(bands: Band[]): string | null {
  if (!Array.isArray(bands) || bands.length < 2) return 'Informe pelo menos duas faixas.';
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    if (typeof b.from !== 'number' || !Number.isFinite(b.from) || b.from < 1 || b.from > 5) return 'Cada faixa começa numa nota de 1 a 5.';
    if (!b.label?.trim()) return 'Dê um nome a cada faixa.';
    if (i === 0 && b.from !== 1) return 'A primeira faixa começa em 1.';
    if (i > 0 && b.from <= bands[i - 1].from) return 'As faixas precisam estar em ordem crescente.';
  }
  return null;
}

export type AnswerRow = { topicId: string | null; groupId: string | null; impact: number | null; financial: number | null };
export type DimensionStats = { average: number | null; valid: number; na: number; band: string | null; material: boolean; insufficient: boolean };
export type TopicStats = { topicId: string; impact: DimensionStats; financial: DimensionStats; status: MaterialityStatus };
export type MaterialityStatus = 'AMBAS' | 'IMPACTO' | 'FINANCEIRA' | 'ABAIXO' | 'PENDENTE';
export const STATUS_LABELS: Record<MaterialityStatus, string> = {
  AMBAS: 'Material nas duas dimensões',
  IMPACTO: 'Material por impacto',
  FINANCEIRA: 'Material financeiramente',
  ABAIXO: 'Abaixo dos limites definidos',
  PENDENTE: 'Pendente de avaliação',
};

/**
 * Média ponderada de uma dimensão: cada nota válida (1 a 5) pesa o peso do público de quem respondeu (padrão 1:
 * média simples = soma ÷ quantidade). NA (null) não entra nem como zero; fica contada à parte.
 */
export function dimension(values: { value: number | null; weight: number }[], opts: { bands: Band[]; limit: number; minValid: number }): DimensionStats {
  const valid = values.filter((v) => v.value != null && v.value >= 1 && v.value <= 5 && v.weight > 0);
  const na = values.length - valid.length;
  const weightSum = valid.reduce((s, v) => s + v.weight, 0);
  const average = valid.length && weightSum > 0 ? Math.round((valid.reduce((s, v) => s + (v.value as number) * v.weight, 0) / weightSum) * 100) / 100 : null;
  const insufficient = valid.length < Math.max(1, opts.minValid);
  return {
    average,
    valid: valid.length,
    na,
    band: insufficient ? null : bandOf(average, opts.bands),
    material: !insufficient && average != null && average >= opts.limit,
    insufficient,
  };
}

/** Consolida as respostas por tema: médias, faixas e situação de materialidade (sem classificação artificial). */
export function consolidate(
  topicIds: string[],
  answers: AnswerRow[],
  weights: Map<string, number>,
  opts: { bands: Band[]; limit: number; minValid: number },
): TopicStats[] {
  return topicIds.map((topicId) => {
    const mine = answers.filter((a) => a.topicId === topicId);
    const w = (a: AnswerRow) => (a.groupId ? weights.get(a.groupId) ?? 1 : 1);
    const impact = dimension(mine.map((a) => ({ value: a.impact, weight: w(a) })), opts);
    const financial = dimension(mine.map((a) => ({ value: a.financial, weight: w(a) })), opts);
    let status: MaterialityStatus;
    if (impact.insufficient && financial.insufficient) status = 'PENDENTE';
    else if (impact.material && financial.material) status = 'AMBAS';
    else if (impact.material) status = 'IMPACTO';
    else if (financial.material) status = 'FINANCEIRA';
    else if (impact.insufficient || financial.insufficient) status = 'PENDENTE';
    else status = 'ABAIXO';
    return { topicId, impact, financial, status };
  });
}

/** Linha de importação de tema (CSV): valida e normaliza. */
export function normalizeTopicRow(row: Record<string, string>, groupsByName: Map<string, string>): { ok: true; value: { code: string; name: string; description: string | null; pillar: Pillar; groupIds: string[]; impactScore: number | null; financialScore: number | null; classification: string | null } } | { ok: false; error: string } {
  const code = (row.code ?? '').trim();
  const name = (row.name ?? '').trim();
  if (!code) return { ok: false, error: 'sem código' };
  if (!name) return { ok: false, error: 'sem nome do tema' };
  const pillarText = plain((row.pillar ?? '').trim());
  const pillar: Pillar | null = pillarText.startsWith('amb') || pillarText === 'e' ? 'AMBIENTAL' : pillarText.startsWith('soc') || pillarText === 's' ? 'SOCIAL' : pillarText.startsWith('gov') || pillarText === 'g' ? 'GOVERNANCA' : null;
  if (!pillar) return { ok: false, error: 'pilar inválido (use Ambiental, Social ou Governança)' };
  const score = (v?: string) => {
    const t = (v ?? '').trim().replace(',', '.');
    if (!t) return { ok: true as const, value: null };
    const n = Number(t);
    return n >= 1 && n <= 5 ? { ok: true as const, value: n } : { ok: false as const, value: null };
  };
  const impact = score(row.impact);
  const financial = score(row.financial);
  if (!impact.ok) return { ok: false, error: 'avaliação de impacto fora de 1 a 5' };
  if (!financial.ok) return { ok: false, error: 'avaliação financeira fora de 1 a 5' };
  const groupIds: string[] = [];
  for (const g of (row.groups ?? '').split(/[|;,]/).map((x) => x.trim()).filter(Boolean)) {
    const id = groupsByName.get(plain(g));
    if (!id) return { ok: false, error: `público "${g}" não cadastrado` };
    groupIds.push(id);
  }
  return {
    ok: true,
    value: { code: code.slice(0, 30), name: name.slice(0, 200), description: (row.description ?? '').trim().slice(0, 2000) || null, pillar, groupIds, impactScore: impact.value, financialScore: financial.value, classification: (row.classification ?? '').trim().slice(0, 60) || null },
  };
}

export const plainKey = plain;
