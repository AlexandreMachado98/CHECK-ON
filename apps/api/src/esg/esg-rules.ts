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
  CENSO: 'Censo de diversidade e inclusão',
  OUTRO: 'Outro',
} as const;
export const ACTION_STATUSES = { SUGERIDO: 'Sugestão (aguarda aprovação)', PLANEJADO: 'Planejado', EM_ANDAMENTO: 'Em andamento', CONCLUIDO: 'Concluído', DESCARTADO: 'Sugestão descartada' } as const;
export const PRIORITIES = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' } as const;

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

/** impact/financial: 1 a 5, null = NA (conta à parte), undefined = dimensão não perguntada (fora da conta). */
export type AnswerRow = { topicId: string | null; groupId: string | null; impact: number | null | undefined; financial: number | null | undefined };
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
    const impact = dimension(mine.filter((a) => a.impact !== undefined).map((a) => ({ value: a.impact ?? null, weight: w(a) })), opts);
    const financial = dimension(mine.filter((a) => a.financial !== undefined).map((a) => ({ value: a.financial ?? null, weight: w(a) })), opts);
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

// ── Questionário importado (CSV): perguntas por público ──────────────────────

export const DIMENSIONS = ['IMPACTO', 'FINANCEIRA'] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export type QuestionOption = { value: string; label: string };
/** Alternativas padrão das duas escalas (percepção, sem resposta certa ou errada). */
export const DEFAULT_OPTIONS: QuestionOption[] = [
  { value: '1', label: 'Muito baixa' },
  { value: '2', label: 'Baixa' },
  { value: '3', label: 'Moderada' },
  { value: '4', label: 'Alta' },
  { value: '5', label: 'Crítica' },
  { value: 'NA', label: 'Não sei avaliar' },
];
const OPTION_VALUES = new Set(DEFAULT_OPTIONS.map((o) => o.value));

export type ImportSection = { key: string; name: string; focus?: string | null; groupId?: string | null; include: boolean };
export type ImportQuestion = { externalId: string; sectionKey: string; order: number; text: string; topicCodes: string[]; dimensions: string[]; options: QuestionOption[]; required: boolean };

/**
 * Confere a importação antes de gravar (o portal já mostra a prévia, mas a API não confia nela): seções, ids únicos,
 * textos, dimensões e alternativas da escala. Devolve a lista de problemas (vazia = pode gravar).
 */
export function questionImportProblems(sections: ImportSection[], questions: ImportQuestion[], groupIds: Set<string>): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const usedGroups = new Set<string>();
  const usedNames = new Set<string>();
  for (const s of sections) {
    if (keys.has(s.key)) problems.push(`Público "${s.name}" aparece duas vezes.`);
    keys.add(s.key);
    if (!s.include) continue;
    if ((s.name ?? '').trim().length < 2) problems.push('Um público está sem nome.');
    if (s.groupId) {
      if (!groupIds.has(s.groupId)) problems.push(`Público "${s.name}": cadastro de parte interessada não encontrado.`);
      if (usedGroups.has(s.groupId)) problems.push(`Público "${s.name}": duas seções ligadas ao mesmo cadastro de parte interessada.`);
      usedGroups.add(s.groupId);
    } else {
      const k = plain(s.name.trim());
      if (usedNames.has(k)) problems.push(`Público "${s.name}" repetido.`);
      usedNames.add(k);
    }
  }
  const included = new Set(sections.filter((s) => s.include).map((s) => s.key));
  const ids = new Set<string>();
  let count = 0;
  for (const q of questions) {
    const label = `Pergunta ${q.externalId || '(sem id)'}`;
    if (!keys.has(q.sectionKey)) { problems.push(`${label}: público não encontrado.`); continue; }
    if (!included.has(q.sectionKey)) continue;
    count++;
    const id = (q.externalId ?? '').trim();
    if (!id) problems.push('Há pergunta sem pergunta_id.');
    else if (ids.has(id)) problems.push(`${label}: pergunta_id repetido.`);
    ids.add(id);
    if ((q.text ?? '').trim().length < 5) problems.push(`${label}: texto da pergunta vazio ou curto demais.`);
    const dims = new Set(q.dimensions);
    if (!dims.size || [...dims].some((d) => !(DIMENSIONS as readonly string[]).includes(d))) problems.push(`${label}: informe as dimensões (impacto e/ou financeira).`);
    const values = q.options.map((o) => o.value);
    if (q.options.length < 2) problems.push(`${label}: informe pelo menos duas alternativas.`);
    if (values.some((v) => !OPTION_VALUES.has(v))) problems.push(`${label}: alternativas aceitas são 1 a 5 e NA.`);
    if (new Set(values).size !== values.length) problems.push(`${label}: alternativa repetida.`);
    if (q.options.some((o) => !(o.label ?? '').trim())) problems.push(`${label}: alternativa sem descrição.`);
  }
  if (!count) problems.push('Nenhuma pergunta nos públicos marcados.');
  return [...new Set(problems)];
}

/** Valor de uma dimensão na resposta: número 1 a 5, null (NA) — sempre entre as alternativas da pergunta. */
export function answerValueOk(value: number | null | undefined, options: QuestionOption[]): boolean {
  if (value === undefined) return false;
  const v = value === null ? 'NA' : String(value);
  return options.some((o) => o.value === v);
}

// ── Sugestões automáticas de planos de ação (para cada situação) ─────────────

export type Suggestion = { description: string; objective: string; goal: string; indicator: string; priority: keyof typeof PRIORITIES; opportunity: string };
type Library = { words: string[]; description: string; objective: string; goal: string; indicator: string }[];

/** Ações por assunto do tema (procura as palavras no nome e na descrição do tema). */
export const TOPIC_ACTIONS: Library = [
  { words: ['efeito estufa', 'gee', 'carbono', 'clima'], description: 'Inventário anual de emissões de gases de efeito estufa (escopos 1 e 2) com meta de redução', objective: 'Medir e reduzir as emissões da operação.', goal: 'Inventário publicado e redução anual definida', indicator: 'tCO2e por km rodado' },
  { words: ['emissoes atmosfericas'], description: 'Controle de emissões atmosféricas: inspeção de fumaça preta e manutenção de motores e filtros', objective: 'Reduzir emissões de poluentes da frota.', goal: '100% da frota com inspeção de opacidade no prazo', indicator: '% de veículos aprovados na inspeção de opacidade' },
  { words: ['combustivel', 'consumo'], description: 'Programa de eficiência no consumo de combustível (telemetria, condução econômica, calibragem de pneus)', objective: 'Reduzir consumo, custo e emissões.', goal: 'Melhorar o km/l médio da frota', indicator: 'km/l médio da frota' },
  { words: ['residuo', 'pneu', 'oleo', 'lubrificante'], description: 'Plano de gerenciamento de resíduos (pneus, óleos, filtros e embalagens) com destinação licenciada e comprovada', objective: 'Garantir destinação adequada e rastreável dos resíduos.', goal: '100% dos resíduos com comprovante de destinação', indicator: '% de resíduos com destinação comprovada (MTR/certificado)' },
  { words: ['solo', 'contaminacao', 'vazamento'], description: 'Prevenção de vazamentos: kits de mitigação nos veículos, inspeção de tanques e da área de abastecimento', objective: 'Evitar contaminação do solo e da água.', goal: 'Zero vazamentos sem resposta imediata', indicator: 'Nº de vazamentos e tempo de resposta' },
  { words: ['renovacao da frota', 'idade da frota'], description: 'Plano de renovação da frota com critérios de idade, consumo e emissões', objective: 'Manter a frota eficiente e segura.', goal: 'Idade média da frota dentro do limite contratual', indicator: 'Idade média da frota (anos)' },
  { words: ['manutencao', 'conservacao', 'veiculo'], description: 'Plano de manutenção preventiva com checklist diário e controle de vencimentos', objective: 'Reduzir falhas mecânicas e paradas.', goal: '≥ 95% das preventivas realizadas no prazo', indicator: '% de manutenções preventivas no prazo' },
  { words: ['acidente', 'transito', 'direcao defensiva'], description: 'Programa de direção defensiva com investigação de acidentes e quase-acidentes', objective: 'Reduzir acidentes de trânsito.', goal: 'Reduzir a taxa de acidentes ano a ano', indicator: 'Acidentes por milhão de km rodados' },
  { words: ['seguranca dos motoristas', 'seguranca durante o transporte', 'seguranca no transporte'], description: 'Rotina de segurança no transporte (checklist pré-viagem, uso de cinto, velocidade monitorada)', objective: 'Proteger motoristas e passageiros.', goal: '100% das viagens com checklist pré-viagem', indicator: '% de viagens com checklist e excesso de velocidade por 1.000 km' },
  { words: ['fadiga', 'sonolencia', 'jornada'], description: 'Gestão de jornada e fadiga (controle de horas, pausas obrigatórias e monitoramento de fadiga)', objective: 'Prevenir acidentes por fadiga e cumprir a lei da jornada.', goal: '100% das jornadas dentro do limite legal', indicator: '% de jornadas dentro do limite e alertas de fadiga' },
  { words: ['treinamento', 'capacitacao'], description: 'Matriz de treinamentos obrigatórios com reciclagem periódica e avaliação de eficácia', objective: 'Manter as equipes capacitadas.', goal: '100% dos colaboradores com treinamentos em dia', indicator: '% de treinamentos em dia' },
  { words: ['saude e seguranca', 'ocupacional'], description: 'Programa de saúde e segurança ocupacional (PGR, exames, investigação de incidentes)', objective: 'Prevenir acidentes e doenças do trabalho.', goal: 'Reduzir a taxa de frequência de acidentes', indicator: 'Taxa de frequência de acidentes de trabalho' },
  { words: ['saude fisica', 'saude mental', 'bem-estar dos colaboradores'], description: 'Programa de saúde física e mental (apoio psicológico, campanhas e acompanhamento)', objective: 'Cuidar da saúde dos colaboradores.', goal: 'Programa ativo com adesão crescente', indicator: '% de participação e afastamentos por saúde' },
  { words: ['condicoes de trabalho', 'alojamento'], description: 'Inspeção periódica de alojamentos e condições de trabalho com plano de correção', objective: 'Garantir condições dignas de trabalho.', goal: '100% dos alojamentos inspecionados no período', indicator: '% de não conformidades corrigidas no prazo' },
  { words: ['assedio', 'discriminacao', 'diversidade', 'inclusao'], description: 'Programa de respeito, diversidade e inclusão (campanhas, treinamento de lideranças e canal de denúncia)', objective: 'Ambiente de trabalho respeitoso e inclusivo.', goal: 'Índice de inclusão do censo ≥ 80%', indicator: 'Índice de inclusão e relatos de discriminação (Censo de Diversidade)' },
  { words: ['direitos humanos', 'trabalhista', 'associacao', 'negociacao coletiva'], description: 'Diálogo periódico com sindicatos e verificação de conformidade trabalhista', objective: 'Respeitar direitos humanos e trabalhistas.', goal: 'Reuniões periódicas registradas e zero autuações trabalhistas', indicator: 'Nº de reuniões registradas e autuações' },
  { words: ['remuneracao', 'beneficio'], description: 'Revisão da política de remuneração e benefícios com pesquisa salarial', objective: 'Remuneração justa e competitiva.', goal: 'Política revisada e comunicada', indicator: 'Rotatividade (turnover) e pesquisa de satisfação' },
  { words: ['emprego', 'comunidade', 'local'], description: 'Programa de contratação local e relacionamento com as comunidades atendidas', objective: 'Gerar valor para as comunidades.', goal: 'Aumentar a contratação local', indicator: '% de contratações locais e ações na comunidade' },
  { words: ['conforto'], description: 'Pesquisa de satisfação dos passageiros com plano de melhorias de conforto', objective: 'Melhorar a experiência do passageiro.', goal: 'Satisfação ≥ 4 de 5', indicator: 'Nota média de satisfação dos passageiros' },
  { words: ['etica', 'integridade', 'corrupcao', 'fraude'], description: 'Programa de integridade (código de conduta, treinamento anual e canal de denúncia)', objective: 'Prevenir desvios éticos, corrupção e fraude.', goal: '100% dos colaboradores treinados no código de conduta', indicator: '% treinados e denúncias tratadas no prazo' },
  { words: ['fornecedor'], description: 'Avaliação socioambiental dos fornecedores críticos com cláusulas contratuais', objective: 'Reduzir riscos na cadeia de fornecimento.', goal: '100% dos fornecedores críticos avaliados', indicator: '% de fornecedores críticos avaliados' },
  { words: ['requisito', 'legislacao', 'legal', 'contratu'], description: 'Matriz de requisitos legais e contratuais com verificação periódica de atendimento', objective: 'Garantir conformidade legal e contratual.', goal: 'Zero não conformidades legais em auditoria', indicator: '% de requisitos atendidos' },
  { words: ['risco'], description: 'Matriz de riscos operacionais com responsáveis e planos de resposta', objective: 'Antecipar e tratar riscos da operação.', goal: 'Riscos críticos com plano de resposta', indicator: '% de riscos críticos com plano' },
  { words: ['continuidade', 'emergencia'], description: 'Plano de continuidade e resposta a emergências com simulados periódicos', objective: 'Manter a operação e responder bem a emergências.', goal: 'Simulados realizados no período', indicator: 'Nº de simulados e tempo de resposta' },
  { words: ['informacao', 'privacidade', 'dados'], description: 'Plano de segurança da informação e adequação à LGPD (acessos, cópias, conscientização)', objective: 'Proteger dados e sistemas.', goal: 'Zero incidentes de dados não tratados', indicator: 'Nº de incidentes e % de equipe treinada' },
  { words: ['telemetria', 'monitoramento'], description: 'Painel de telemetria com indicadores de condução e devolutiva aos motoristas', objective: 'Usar dados para melhorar a condução.', goal: '100% da frota monitorada', indicator: '% da frota com telemetria e eventos por 1.000 km' },
  { words: ['pontualidade', 'qualidade dos servicos', 'qualidade do servico'], description: 'Indicadores de pontualidade e qualidade do serviço com análise de causas', objective: 'Melhorar a qualidade e a pontualidade.', goal: 'Pontualidade ≥ 95%', indicator: '% de viagens no horário' },
  { words: ['transparencia', 'indicadores de desempenho'], description: 'Relatório periódico de indicadores ESG e de desempenho aos clientes', objective: 'Dar transparência aos resultados.', goal: 'Relatório publicado no período', indicator: 'Relatórios entregues no prazo' },
  { words: ['custo'], description: 'Gestão de custos operacionais com metas por centro de custo', objective: 'Reduzir custos sem perder qualidade.', goal: 'Reduzir o custo por km', indicator: 'Custo por km rodado' },
];

const PILLAR_FALLBACK: Record<Pillar, { description: string; objective: string; indicator: string }> = {
  AMBIENTAL: { description: 'Plano ambiental para o tema, com meta e indicador mensurável', objective: 'Reduzir o impacto ambiental do tema.', indicator: 'Indicador ambiental do tema (definir)' },
  SOCIAL: { description: 'Plano social para o tema, com público-alvo, meta e indicador', objective: 'Melhorar o desempenho social no tema.', indicator: 'Indicador social do tema (definir)' },
  GOVERNANCA: { description: 'Procedimento de governança para o tema, com responsável e verificação periódica', objective: 'Fortalecer a governança do tema.', indicator: 'Indicador de governança do tema (definir)' },
};

export function topicActions(topic: { name: string; description?: string | null; pillar: string }, max = 2) {
  const text = plain(`${topic.name} ${topic.description ?? ''}`);
  const hits = TOPIC_ACTIONS.filter((a) => a.words.some((w) => text.includes(plain(w)))).slice(0, max);
  if (hits.length) return hits;
  const f = PILLAR_FALLBACK[(topic.pillar as Pillar)] ?? PILLAR_FALLBACK.SOCIAL;
  return [{ words: [], description: f.description, objective: f.objective, goal: 'Meta definida e acompanhada no período', indicator: f.indicator }];
}

const num = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }));

/**
 * Sugestões para um tema conforme a situação dele na consolidação: material nas duas dimensões, só por impacto, só
 * financeiramente, crítico, abaixo do limite (monitorar) ou pendente (dados insuficientes: ampliar a consulta).
 */
export function suggestionsForTopic(topic: { code: string; name: string; description?: string | null; pillar: string }, s: { status: MaterialityStatus; impact: DimensionStats; financial: DimensionStats }, approved = false): Suggestion[] {
  const label = `${topic.code} — ${topic.name}`;
  const scores = `impacto ${num(s.impact.average)}, financeira ${num(s.financial.average)}`;
  const critical = s.impact.band === 'Crítica' || s.financial.band === 'Crítica';
  const actions = (priority: Suggestion['priority'], opportunity: string, extra?: (a: Library[number]) => Partial<Suggestion>) =>
    topicActions(topic).map((a) => ({ description: `${a.description} (${label})`, objective: a.objective, goal: a.goal, indicator: a.indicator, priority, opportunity, ...extra?.(a) }));
  switch (s.status) {
    case 'AMBAS':
      return actions('ALTA', `${label}: material nas duas dimensões (${scores})${critical ? ', faixa crítica' : ''}.`);
    case 'IMPACTO':
      return actions(critical ? 'ALTA' : 'MEDIA', `${label}: material por impacto nas pessoas e no meio ambiente (${scores}).`, (a) => ({ objective: `${a.objective} Foco em reduzir o impacto.` }));
    case 'FINANCEIRA':
      return [
        ...actions(critical ? 'ALTA' : 'MEDIA', `${label}: material financeiramente (${scores}).`, (a) => ({ objective: `${a.objective} Foco no risco e na oportunidade financeira.` })),
        { description: `Avaliar o efeito financeiro do tema ${label} (custos, contratos, multas e oportunidades)`, objective: 'Quantificar riscos e oportunidades financeiras do tema.', goal: 'Análise registrada e apresentada à gestão', indicator: 'Valor estimado de risco/oportunidade', priority: 'MEDIA', opportunity: `${label}: material financeiramente (${scores}).` },
      ];
    case 'ABAIXO':
      return [{ description: `Manter o monitoramento do tema ${label} e reavaliar no próximo ciclo`, objective: 'Acompanhar o tema mesmo abaixo do limite de materialidade.', goal: 'Tema reavaliado no próximo questionário', indicator: 'Médias de impacto e financeira no próximo ciclo', priority: approved ? 'MEDIA' : 'BAIXA', opportunity: `${label}: abaixo dos limites definidos (${scores})${approved ? ', mas aprovado como material pela gestão' : ''}.` }];
    case 'PENDENTE':
    default:
      return [{ description: `Ampliar a consulta sobre o tema ${label} (incluir em questionários e convidar mais públicos relacionados)`, objective: 'Ter avaliações suficientes para classificar o tema.', goal: 'Atingir o mínimo de avaliações válidas nas duas dimensões', indicator: 'Nº de avaliações válidas por dimensão', priority: approved ? 'ALTA' : 'MEDIA', opportunity: `${label}: dados insuficientes para classificar (${s.impact.valid} e ${s.financial.valid} avaliações válidas).` }];
  }
}
