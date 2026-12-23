/**
 * Regras do Censo de Diversidade e Inclusão (funções puras, testáveis): validação das perguntas, distribuição
 * com supressão de grupos pequenos (e supressão complementar), indicadores percentuais e comparabilidade.
 * Nada de nota individual, gabarito ou ranking de pessoas: só consolidado.
 */

export const QUESTION_TYPES = ['UNICA', 'MULTIPLA', 'TEXTO'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const PREFER_NOT = 'Prefiro não responder';
/** Grupo mínimo exibido (LGPD: dado sensível). A empresa pode subir, nunca descer. */
export const MIN_GROUP = 5;

export const EVIDENCE_KINDS = {
  COMUNICADO: 'Comunicado interno',
  ARTE: 'Arte de divulgação',
  CAMPANHA: 'Registro de campanha',
  ATA: 'Ata de reunião',
  APROVACAO: 'Registro de aprovação',
  EXECUCAO: 'Comprovante de execução de plano de ação',
  OUTRO: 'Outro',
} as const;
export const PRIORITIES = { BAIXA: 'Baixa', MEDIA: 'Média', ALTA: 'Alta' } as const;
export const ACTION_STATUSES = { RASCUNHO: 'Rascunho (sugestão)', PLANEJADO: 'Planejado', EM_ANDAMENTO: 'Em andamento', CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado' } as const;

export const plain = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
export const isAbstention = (v: string | null | undefined) => !plain(v) || plain(v) === plain(PREFER_NOT);
export const isAgree = (v: string) => /^concordo (totalmente|parcialmente)/.test(plain(v));
export const isYes = (v: string) => /^sim\b/.test(plain(v));
export const isPartial = (v: string) => plain(v).includes('parcial');

export type CensusQuestion = { externalId: string; section: string; order: number; text: string; type: string; options: string[]; required: boolean; indicator?: string | null };

/** Problemas das perguntas antes de gravar (mesma conferência da prévia do portal). */
export function questionProblems(questions: CensusQuestion[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  if (!questions.length) out.push('Nenhuma pergunta.');
  for (const q of questions) {
    const label = `Pergunta ${q.externalId || '(sem id)'}`;
    const id = (q.externalId ?? '').trim();
    if (!id) out.push('Há pergunta sem pergunta_id.');
    else if (ids.has(id)) out.push(`${label}: pergunta_id repetido.`);
    ids.add(id);
    if ((q.text ?? '').trim().length < 3) out.push(`${label}: texto vazio.`);
    if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) out.push(`${label}: tipo deve ser resposta única, múltipla ou texto.`);
    if (q.type !== 'TEXTO') {
      const opts = q.options.map((o) => o.trim()).filter(Boolean);
      if (opts.length < 2) out.push(`${label}: informe pelo menos duas alternativas.`);
      if (new Set(opts.map(plain)).size !== opts.length) out.push(`${label}: alternativa repetida.`);
    }
  }
  return [...new Set(out)];
}

/** Alternativas da pergunta com "Prefiro não responder" garantida (perguntas pessoais sempre têm como não responder). */
export function withPreferNot(type: string, options: string[]): string[] {
  const opts = options.map((o) => o.trim()).filter(Boolean);
  if (type === 'TEXTO' || opts.some((o) => plain(o) === plain(PREFER_NOT))) return opts;
  return [...opts, PREFER_NOT];
}

export type DistItem = { label: string; count: number | null; pct: number | null; suppressed: boolean };
export type Distribution = { respondents: number; valid: number; abstentions: number; multi: boolean; insufficient: boolean; items: DistItem[] };

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

/**
 * Distribuição das respostas de uma pergunta. Válidas = quem escolheu alguma alternativa que não seja "Prefiro não
 * responder" (em branco e abstenção não contam como negativa). Grupo com menos de k pessoas fica oculto; em resposta
 * única, se só um grupo ficar oculto, o menor visível também é ocultado (o total permitiria deduzir o oculto).
 */
export function distribution(answers: string[][], options: string[], multi: boolean, k: number): Distribution {
  const labels = options.filter((o) => !isAbstention(o));
  const respondents = answers.length;
  const chosen = answers.map((vals) => vals.filter((v) => !isAbstention(v)));
  const validRows = chosen.filter((v) => v.length);
  const valid = validRows.length;
  const abstentions = respondents - valid;
  const counts = labels.map((l) => validRows.filter((v) => v.some((x) => plain(x) === plain(l))).length);
  if (valid < k) return { respondents, valid, abstentions, multi, insufficient: true, items: labels.map((label) => ({ label, count: null, pct: null, suppressed: true })) };
  const hidden = counts.map((c) => c > 0 && c < k);
  if (!multi && hidden.filter(Boolean).length === 1) {
    // Supressão complementar: o menor grupo visível (com gente) também some.
    const candidates = counts.map((c, i) => ({ c, i })).filter((x) => !hidden[x.i] && x.c > 0).sort((a, b) => a.c - b.c);
    if (candidates.length) hidden[candidates[0].i] = true;
  }
  return {
    respondents, valid, abstentions, multi, insufficient: false,
    items: labels.map((label, i) => (hidden[i] ? { label, count: null, pct: null, suppressed: true } : { label, count: counts[i], pct: pct(counts[i], valid), suppressed: false })),
  };
}

export type Rate = { numerator: number | null; valid: number; abstentions: number; respondents: number; pct: number | null; insufficient: boolean; suppressed: boolean };

/**
 * Indicador percentual (numerador ÷ respostas válidas × 100). Abaixo de k respostas válidas: dados insuficientes.
 * Se o grupo contado (ou o restante, que o total deixaria deduzir) tiver menos de k pessoas, o valor fica oculto.
 */
export function rate(answers: string[][], match: (v: string) => boolean, k: number): Rate {
  const respondents = answers.length;
  const validRows = answers.map((vals) => vals.filter((v) => !isAbstention(v))).filter((v) => v.length);
  const valid = validRows.length;
  const abstentions = respondents - valid;
  if (valid < k) return { numerator: null, valid, abstentions, respondents, pct: null, insufficient: true, suppressed: false };
  const numerator = validRows.filter((v) => v.some(match)).length;
  const small = (n: number) => n > 0 && n < k;
  if (small(numerator) || small(valid - numerator)) return { numerator: null, valid, abstentions, respondents, pct: null, insufficient: false, suppressed: true };
  return { numerator, valid, abstentions, respondents, pct: pct(numerator, valid), insufficient: false, suppressed: false };
}

/** Papéis das perguntas nos indicadores: pelo pergunta_id do modelo (CD01…CD12) ou, se não houver, pelo texto/indicador. */
export const ROLES = {
  age: { id: 'CD01', words: ['faixa etaria'] },
  gender: { id: 'CD02', words: ['genero'] },
  race: { id: 'CD03', words: ['cor ou raca', 'raca', 'etnia'] },
  pcd: { id: 'CD04', words: ['deficiencia', 'pcd'] },
  education: { id: 'CD05', words: ['escolaridade'] },
  area: { id: 'CD06', words: ['area de atuacao', 'setor'] },
  leadership: { id: 'CD07', words: ['lideranca', 'cargo de gestao'] },
  equality: { id: 'CD08', words: ['igualdade de oportunidades'] },
  inclusion: { id: 'CD09', words: ['respeito', 'inclus'] },
  discrimination: { id: 'CD10', words: ['preconceito', 'discrimina'] },
  channels: { id: 'CD11', words: ['canais de denuncia', 'canal de denuncia', 'denuncia'] },
  suggestions: { id: 'CD12', words: ['sugest', 'melhoria'] },
} as const;
export type Role = keyof typeof ROLES;

export function roleMap<Q extends { externalId: string; text: string; indicator?: string | null }>(questions: Q[]): Partial<Record<Role, Q>> {
  const out: Partial<Record<Role, Q>> = {};
  const used = new Set<Q>();
  for (const role of Object.keys(ROLES) as Role[]) {
    const q = questions.find((x) => plain(x.externalId) === plain(ROLES[role].id));
    if (q) { out[role] = q; used.add(q); }
  }
  for (const role of Object.keys(ROLES) as Role[]) {
    if (out[role]) continue;
    const q = questions.find((x) => !used.has(x) && ROLES[role].words.some((w) => plain(`${x.indicator ?? ''} ${x.text}`).includes(w)));
    if (q) { out[role] = q; used.add(q); }
  }
  return out;
}

/** Assinatura da pergunta (texto e alternativas): só compara anos com a mesma pergunta. */
export const signature = (q: { text: string; options: string[]; type: string } | null | undefined) =>
  q ? `${q.type}|${plain(q.text)}|${q.options.map(plain).filter((o) => o !== plain(PREFER_NOT)).sort().join('|')}` : null;

/** Diferença em pontos percentuais (null quando falta um dos lados). */
export const ppDiff = (now: number | null, before: number | null) => (now == null || before == null ? null : Math.round((now - before) * 10) / 10);
