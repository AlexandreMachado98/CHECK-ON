// ─── Importação de questionário (CSV) da Materialidade ESG ──────────────────
//
// Lê o arquivo no navegador com o Papa Parse (aspas, vírgulas e quebras de linha dentro dos campos), aceita UTF-8
// com ou sem BOM (e Windows-1252, como o Excel às vezes salva) e separador ";" ou ",". O "|" separa vários
// códigos, dimensões e alternativas numa mesma coluna; nas alternativas, o primeiro ":" separa valor e descrição.
// O resultado é um rascunho editável na prévia; a API confere tudo de novo antes de gravar.

import Papa from 'papaparse';

export type Dimension = 'IMPACTO' | 'FINANCEIRA';
export type QuestionOption = { value: string; label: string };
export type DraftSection = { key: string; name: string; focus: string; groupId: string | null; include: boolean };
export type DraftQuestion = { uid: string; externalId: string; sectionKey: string; order: number; text: string; topicCodes: string[]; dimensions: Dimension[]; options: QuestionOption[]; required: boolean; line: number | null };
export type ImportIssue = { line: number | null; message: string };
export type Draft = { sections: DraftSection[]; questions: DraftQuestion[]; errors: ImportIssue[]; warnings: ImportIssue[] };

export const DIMENSION_LABELS: Record<Dimension, string> = { IMPACTO: 'Materialidade de impacto', FINANCEIRA: 'Materialidade financeira' };
export const DIMENSION_QUESTIONS: Record<Dimension, string> = {
  IMPACTO: 'Qual a relevância desse tema em relação aos impactos sobre as pessoas e o meio ambiente?',
  FINANCEIRA: 'Qual a relevância desse tema em relação aos riscos e oportunidades financeiras para a empresa?',
};
export const DEFAULT_OPTIONS: QuestionOption[] = [
  { value: '1', label: 'Muito baixa' },
  { value: '2', label: 'Baixa' },
  { value: '3', label: 'Moderada' },
  { value: '4', label: 'Alta' },
  { value: '5', label: 'Crítica' },
  { value: 'NA', label: 'Não sei avaliar' },
];
const VALID_VALUES = new Set(DEFAULT_OPTIONS.map((o) => o.value));

export const TEMPLATE_HEADER = ['publico_id', 'publico', 'foco', 'pergunta_id', 'ordem', 'pergunta', 'temas_codigos', 'dimensoes', 'opcoes', 'obrigatoria'];
const OPTIONS_TEXT = DEFAULT_OPTIONS.map((o) => `${o.value}:${o.label}`).join('|');
/** Modelo para baixar: cabeçalho e linhas de exemplo (substitua pelo conteúdo real). */
export const TEMPLATE_ROWS: string[][] = [
  TEMPLATE_HEADER,
  ['P01', '(nome do público)', '(objetivo da avaliação deste público)', 'P01-Q01', '1', '(texto da pergunta)', '(código do tema)', 'impacto|financeira', OPTIONS_TEXT, 'sim'],
  ['P01', '(nome do público)', '(objetivo da avaliação deste público)', 'P01-Q02', '2', '(texto da pergunta ligada a dois temas)', '(código 1)|(código 2)', 'impacto|financeira', OPTIONS_TEXT, 'não'],
];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const headerKey = (h: string) => plain(h.replace(/^\uFEFF/, '')).replace(/[\s-]+/g, '_');
/** Mensagens da leitura do CSV em português (as do Papa Parse vêm em inglês). */
export function csvReadMessage(e: { code?: string; message: string }): string | null {
  switch (e.code) {
    case 'UndetectableDelimiter': return null;
    case 'TooFewFields': return 'linha com menos colunas que o cabeçalho (confira os separadores).';
    case 'TooManyFields': return 'linha com mais colunas que o cabeçalho (texto com ";" precisa estar entre aspas).';
    case 'MissingQuotes': return 'aspas abertas e não fechadas.';
    case 'InvalidQuotes': return 'aspas fora do lugar no campo.';
    default: return e.message;
  }
}

let seq = 0;
export const newUid = () => `q${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Texto do arquivo: UTF-8 (com ou sem BOM); se não for UTF-8 válido, Windows-1252. */
export async function readCsvText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  return text.replace(/^\uFEFF/, '');
}

export function parseDimensions(cell: string): { value: Dimension[]; bad: string[] } {
  const parts = cell.split('|').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { value: ['IMPACTO', 'FINANCEIRA'], bad: [] };
  const out = new Set<Dimension>();
  const bad: string[] = [];
  for (const p of parts) {
    const k = plain(p);
    if (k.includes('impact')) out.add('IMPACTO');
    else if (k.includes('financ')) out.add('FINANCEIRA');
    else if (k === 'dupla' || k.includes('ambas') || k.includes('dupla materialidade')) { out.add('IMPACTO'); out.add('FINANCEIRA'); }
    else bad.push(p);
  }
  return { value: [...out].sort() as Dimension[], bad };
}

/** "1:Muito baixa|...|NA:Não sei avaliar" — o primeiro ":" separa valor e descrição. Vazio = escala padrão. */
export function parseOptions(cell: string): { value: QuestionOption[]; bad: string[] } {
  const parts = cell.split('|').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { value: DEFAULT_OPTIONS, bad: [] };
  const bad: string[] = [];
  const value = parts.map((p) => {
    const i = p.indexOf(':');
    // Sem ":" aceita também "1 – Muito baixa".
    const dash = i < 0 ? /^(\d|n\.?\s*\/?\s*a\.?)\s*[-–—]\s*(.+)$/i.exec(p) : null;
    const rawValue = (dash ? dash[1] : i >= 0 ? p.slice(0, i) : p).trim();
    const label = (dash ? dash[2] : i >= 0 ? p.slice(i + 1) : '').trim();
    const v = /^n\.?\s*\/?\s*a\.?$/i.test(rawValue) ? 'NA' : rawValue;
    if (!VALID_VALUES.has(v)) bad.push(p);
    return { value: v, label: label || DEFAULT_OPTIONS.find((o) => o.value === v)?.label || rawValue };
  });
  return { value, bad };
}

export function parseRequired(cell: string): boolean | null {
  const k = plain(cell);
  if (['sim', 's', 'true', 'verdadeiro', '1', 'x', 'yes', 'y', 'obrigatoria', 'obrigatorio'].includes(k)) return true;
  if (['', 'nao', 'n', 'false', 'falso', '0', 'no', 'opcional'].includes(k)) return false;
  return null;
}

export const splitCodes = (cell: string) => [...new Set(cell.split('|').map((c) => c.trim()).filter(Boolean))];

/** Interpreta o CSV em públicos e perguntas (com erros e avisos por linha). */
export function parseQuestionCsv(text: string): Draft {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  if (!text.trim()) return { sections: [], questions: [], errors: [{ line: null, message: 'O arquivo está vazio.' }], warnings };
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [';', ',', '\t'],
    transformHeader: headerKey,
  });
  for (const e of parsed.errors.slice(0, 20)) {
    const msg = csvReadMessage(e);
    if (msg) errors.push({ line: e.row != null ? e.row + 2 : null, message: `Leitura do arquivo: ${msg}` });
  }
  const fields = parsed.meta.fields ?? [];
  const missing = ['pergunta_id', 'pergunta'].filter((f) => !fields.includes(f));
  if (!fields.includes('publico_id') && !fields.includes('publico')) missing.push('publico');
  if (missing.length) {
    errors.push({ line: 1, message: `Faltam colunas no cabeçalho: ${missing.join(', ')}. Baixe o modelo CSV para ver o formato.` });
    return { sections: [], questions: [], errors, warnings };
  }
  const sections = new Map<string, DraftSection>();
  const questions: DraftQuestion[] = [];
  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const get = (k: string) => (row[k] ?? '').toString().trim();
    const name = get('publico');
    const key = get('publico_id') || plain(name);
    if (!key) { errors.push({ line, message: 'Linha sem publico_id e sem publico.' }); return; }
    const section = sections.get(key);
    if (!section) sections.set(key, { key, name: name || key, focus: get('foco'), groupId: null, include: true });
    else {
      if (name && plain(name) !== plain(section.name)) warnings.push({ line, message: `publico_id ${key} com nome diferente ("${name}"); vale "${section.name}".` });
      if (!section.focus && get('foco')) section.focus = get('foco');
    }
    const dims = parseDimensions(get('dimensoes'));
    if (dims.bad.length) errors.push({ line, message: `Dimensão não reconhecida: ${dims.bad.join(', ')} (use impacto e/ou financeira).` });
    const opts = parseOptions(get('opcoes'));
    if (opts.bad.length) errors.push({ line, message: `Alternativa fora da escala: ${opts.bad.join(', ')} (use 1 a 5 e NA).` });
    const req = parseRequired(get('obrigatoria'));
    if (req === null) errors.push({ line, message: `obrigatoria "${get('obrigatoria')}" não reconhecida (use sim ou não).` });
    const order = Number(get('ordem').replace(',', '.'));
    questions.push({
      uid: newUid(), externalId: get('pergunta_id'), sectionKey: key, order: Number.isFinite(order) && get('ordem') ? order : i + 1, text: get('pergunta'),
      topicCodes: splitCodes(get('temas_codigos')), dimensions: dims.value, options: opts.value, required: !!req, line,
    });
  });
  const sorted = questions.sort((a, b) => a.order - b.order || (a.line ?? 0) - (b.line ?? 0));
  return { sections: [...sections.values()], questions: sorted, errors, warnings };
}

/** Problemas do rascunho (recalculados a cada edição na prévia). Iguais aos que a API confere. */
export function draftProblems(draft: Pick<Draft, 'sections' | 'questions'>): ImportIssue[] {
  const out: ImportIssue[] = [];
  const included = new Set(draft.sections.filter((s) => s.include).map((s) => s.key));
  const ids = new Map<string, number>();
  let count = 0;
  for (const q of draft.questions) {
    if (!included.has(q.sectionKey)) continue;
    count++;
    const label = `Pergunta ${q.externalId || '(sem id)'}`;
    if (!q.externalId.trim()) out.push({ line: q.line, message: 'Pergunta sem pergunta_id.' });
    ids.set(q.externalId.trim(), (ids.get(q.externalId.trim()) ?? 0) + 1);
    if (q.text.trim().length < 5) out.push({ line: q.line, message: `${label}: texto vazio ou curto demais.` });
    if (q.externalId.length > 60) out.push({ line: q.line, message: `${label}: pergunta_id com mais de 60 caracteres.` });
    if (!q.dimensions.length) out.push({ line: q.line, message: `${label}: marque ao menos uma dimensão.` });
    const values = q.options.map((o) => o.value);
    if (q.options.length < 2 || values.some((v) => !VALID_VALUES.has(v)) || new Set(values).size !== values.length) out.push({ line: q.line, message: `${label}: alternativas precisam ser 1 a 5 e NA, sem repetir.` });
  }
  for (const [id, n] of ids) if (id && n > 1) out.push({ line: null, message: `pergunta_id ${id} repetido (${n} vezes).` });
  const groups = draft.sections.filter((s) => s.include && s.groupId).map((s) => s.groupId);
  if (new Set(groups).size !== groups.length) out.push({ line: null, message: 'Dois públicos ligados ao mesmo cadastro de parte interessada.' });
  if (!count) out.push({ line: null, message: 'Nenhuma pergunta nos públicos marcados.' });
  return out;
}

export const optionsText = (opts: QuestionOption[]) => opts.map((o) => `${o.value}:${o.label}`).join('|');

/** Cadastro sugerido para o público do arquivo: mesmo nome, ou primeira palavra igual (ex.: "Clientes – Suzano"). */
export function suggestGroup(name: string, groups: { id: string; name: string }[]): string | null {
  const k = plain(name);
  const exact = groups.find((g) => plain(g.name) === k);
  if (exact) return exact.id;
  const first = (s: string) => plain(s).split(/[^a-z0-9]+/).find((w) => w.length >= 4) ?? '';
  const f = first(name);
  const hits = f ? groups.filter((g) => first(g.name) === f) : [];
  return hits.length === 1 ? hits[0].id : null;
}
