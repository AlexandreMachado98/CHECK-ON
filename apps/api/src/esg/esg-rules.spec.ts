import { describe, expect, it } from 'vitest';
import { DEFAULT_BANDS, DEFAULT_OPTIONS, answerValueOk, suggestionsForTopic, topicActions, bandOf, bandsProblem, consolidate, dimension, normalizeTopicRow, questionImportProblems, suggestTopics, type ImportQuestion } from './esg-rules';

const opts = { bands: DEFAULT_BANDS, limit: 4, minValid: 3 };

describe('média de cada dimensão', () => {
  it('NA não entra como zero nem na quantidade', () => {
    const d = dimension([{ value: 5, weight: 1 }, { value: 3, weight: 1 }, { value: null, weight: 1 }, { value: 4, weight: 1 }], opts);
    expect(d.average).toBe(4);
    expect(d.valid).toBe(3);
    expect(d.na).toBe(1);
    expect(d.band).toBe('Alta');
    expect(d.material).toBe(true);
  });

  it('poucas avaliações: dados insuficientes, sem classificação', () => {
    const d = dimension([{ value: 5, weight: 1 }, { value: null, weight: 1 }], opts);
    expect(d.insufficient).toBe(true);
    expect(d.band).toBeNull();
    expect(d.material).toBe(false);
    expect(d.average).toBe(5);
  });

  it('peso por público: média ponderada', () => {
    const d = dimension([{ value: 5, weight: 2 }, { value: 2, weight: 1 }, { value: 2, weight: 1 }], opts);
    expect(d.average).toBe(3.5);
  });
});

describe('faixas', () => {
  it('limites iniciais', () => {
    expect(bandOf(1.99, DEFAULT_BANDS)).toBe('Muito baixa');
    expect(bandOf(2, DEFAULT_BANDS)).toBe('Baixa');
    expect(bandOf(3.99, DEFAULT_BANDS)).toBe('Moderada');
    expect(bandOf(4.49, DEFAULT_BANDS)).toBe('Alta');
    expect(bandOf(4.5, DEFAULT_BANDS)).toBe('Crítica');
  });
  it('validação das faixas', () => {
    expect(bandsProblem(DEFAULT_BANDS)).toBeNull();
    expect(bandsProblem([{ from: 2, label: 'x' }, { from: 3, label: 'y' }])).toContain('começa em 1');
    expect(bandsProblem([{ from: 1, label: 'x' }, { from: 1, label: 'y' }])).toContain('crescente');
  });
});

describe('situação de materialidade', () => {
  const w = new Map<string, number>();
  const many = (impact: number | null, financial: number | null) => Array.from({ length: 3 }, () => ({ topicId: 't', groupId: null, impact, financial }));
  it('material só numa dimensão é reconhecido naquela dimensão', () => {
    expect(consolidate(['t'], many(5, 2), w, opts)[0].status).toBe('IMPACTO');
    expect(consolidate(['t'], many(2, 5), w, opts)[0].status).toBe('FINANCEIRA');
    expect(consolidate(['t'], many(5, 5), w, opts)[0].status).toBe('AMBAS');
    expect(consolidate(['t'], many(2, 2), w, opts)[0].status).toBe('ABAIXO');
  });
  it('sem respostas suficientes: pendente', () => {
    expect(consolidate(['t'], [], w, opts)[0].status).toBe('PENDENTE');
    expect(consolidate(['t'], many(null, null), w, opts)[0].status).toBe('PENDENTE');
  });
});

describe('importação e sugestão', () => {
  const groups = new Map([['motoristas e colaboradores operacionais', 'g1']]);
  it('normaliza a linha da planilha', () => {
    const r = normalizeTopicRow({ code: 'S01', name: 'Fadiga', pillar: 'Social', groups: 'Motoristas e colaboradores operacionais', impact: '4,5' }, groups);
    expect(r.ok && r.value).toMatchObject({ code: 'S01', pillar: 'SOCIAL', groupIds: ['g1'], impactScore: 4.5 });
    expect(normalizeTopicRow({ code: 'X', name: 'Y', pillar: 'Outro' }, groups)).toMatchObject({ ok: false });
    expect(normalizeTopicRow({ code: 'X', name: 'Y', pillar: 'Ambiental', impact: '7' }, groups)).toMatchObject({ ok: false });
  });
  it('sugere temas pelas palavras do público', () => {
    expect(suggestTopics('fadiga, combustível', [{ id: 'a', name: 'Fadiga e sonolência' }, { id: 'b', name: 'Ética' }, { id: 'c', name: 'Consumo de combustivel' }])).toEqual(['a', 'c']);
  });
});

describe('questionário importado (CSV)', () => {
  const sec = (key: string, include = true) => ({ key, name: `Público ${key}`, include });
  const q = (id: string, sectionKey = 'P1', over: Partial<ImportQuestion> = {}): ImportQuestion => ({ externalId: id, sectionKey, order: 1, text: `Texto da pergunta ${id}`, topicCodes: [], dimensions: ['IMPACTO', 'FINANCEIRA'], options: DEFAULT_OPTIONS, required: true, ...over });

  it('aceita perguntas válidas e ignora as de públicos desmarcados', () => {
    expect(questionImportProblems([sec('P1'), sec('P2', false)], [q('Q1'), q('Q1', 'P2')], new Set())).toEqual([]);
  });

  it('barra pergunta_id repetido, texto vazio, alternativa fora da escala e dimensão inválida', () => {
    const problems = questionImportProblems([sec('P1')], [
      q('Q1'), q('Q1'),
      q('Q2', 'P1', { text: ' ' }),
      q('Q3', 'P1', { options: [{ value: '0', label: 'Zero' }, { value: '1', label: 'Um' }] }),
      q('Q4', 'P1', { dimensions: [] }),
    ], new Set());
    expect(problems.join(' ')).toMatch(/Q1: pergunta_id repetido/);
    expect(problems.join(' ')).toMatch(/Q2: texto/);
    expect(problems.join(' ')).toMatch(/Q3: alternativas aceitas/);
    expect(problems.join(' ')).toMatch(/Q4: informe as dimensões/);
  });

  it('exige ao menos uma pergunta e cadastro de público existente sem repetição', () => {
    expect(questionImportProblems([sec('P1', false)], [q('Q1')], new Set())).toContain('Nenhuma pergunta nos públicos marcados.');
    const g = 'b0a5e8a4-1111-4111-8111-111111111111';
    const problems = questionImportProblems([{ ...sec('A'), groupId: g }, { ...sec('B'), groupId: g }, { ...sec('C'), groupId: 'x' }], [q('Q1', 'A')], new Set([g]));
    expect(problems.join(' ')).toMatch(/mesmo cadastro/);
    expect(problems.join(' ')).toMatch(/não encontrado/);
  });

  it('resposta só vale com alternativa da pergunta (NA = null)', () => {
    expect(answerValueOk(4, DEFAULT_OPTIONS)).toBe(true);
    expect(answerValueOk(null, DEFAULT_OPTIONS)).toBe(true);
    expect(answerValueOk(undefined, DEFAULT_OPTIONS)).toBe(false);
    expect(answerValueOk(null, DEFAULT_OPTIONS.filter((o) => o.value !== 'NA'))).toBe(false);
  });

  it('dimensão não perguntada não conta como NA na consolidação', () => {
    const [t] = consolidate(['T'], [
      { topicId: 'T', groupId: null, impact: 5, financial: undefined },
      { topicId: 'T', groupId: null, impact: 4, financial: undefined },
      { topicId: 'T', groupId: null, impact: null, financial: 3 },
    ], new Map(), { bands: DEFAULT_BANDS, limit: 4, minValid: 2 });
    expect(t.impact).toMatchObject({ average: 4.5, valid: 2, na: 1 });
    expect(t.financial).toMatchObject({ valid: 1, na: 0, insufficient: true });
  });
});

describe('modelo de materialidade VISTEC (CSV da empresa)', () => {
  it('50 perguntas em 7 públicos, válidas para importar', async () => {
    const { VISTEC_MATERIALITY_QUESTIONS, VISTEC_MATERIALITY_SECTIONS } = await import('./vistec-materialidade');
    expect(VISTEC_MATERIALITY_SECTIONS).toHaveLength(7);
    expect(VISTEC_MATERIALITY_QUESTIONS).toHaveLength(50);
    const sections = VISTEC_MATERIALITY_SECTIONS.map((s) => ({ ...s, include: true }));
    expect(questionImportProblems(sections, VISTEC_MATERIALITY_QUESTIONS, new Set())).toEqual([]);
    const per = Object.fromEntries(sections.map((s) => [s.name, VISTEC_MATERIALITY_QUESTIONS.filter((q) => q.sectionKey === s.key).length]));
    expect(per).toMatchObject({ 'Motoristas e colaboradores operacionais': 8, 'Clientes – Suzano': 8, Passageiros: 6, 'Gestores, supervisores e setor administrativo': 10, 'Fornecedores e prestadores de serviços': 6, 'Sindicatos e representantes dos trabalhadores': 7, 'Comunidade local': 5 });
  });
});

describe('temas VISTEC', () => {
  it('cobrem exatamente os códigos citados no questionário VISTEC, com pilar pela letra', async () => {
    const { VISTEC_TOPICS } = await import('./vistec-temas');
    const { VISTEC_MATERIALITY_QUESTIONS } = await import('./vistec-materialidade');
    const cited = new Set(VISTEC_MATERIALITY_QUESTIONS.flatMap((q) => q.topicCodes));
    expect(new Set(VISTEC_TOPICS.map((t) => t.code))).toEqual(cited);
    expect(VISTEC_TOPICS).toHaveLength(36);
    const letter = { E: 'AMBIENTAL', S: 'SOCIAL', G: 'GOVERNANCA' } as const;
    expect(VISTEC_TOPICS.every((t) => t.name.trim() && t.pillar === letter[t.code[0] as 'E' | 'S' | 'G'])).toBe(true);
  });
});

describe('sugestões de planos para cada situação', () => {
  const d = (average: number | null, valid: number, band: string | null = null) => ({ average, valid, na: 0, band, material: false, insufficient: valid < 3 });
  const t = (name: string, pillar = 'SOCIAL') => ({ code: 'X1', name, pillar });
  it('cada um dos 36 temas VISTEC recebe ação do assunto certo (sem cair no genérico)', async () => {
    const { VISTEC_TOPICS } = await import('./vistec-temas');
    const generic = VISTEC_TOPICS.filter((v) => topicActions(v)[0].words.length === 0).map((v) => v.code);
    expect(generic).toEqual([]);
    expect(topicActions(t('Conforto e bem-estar dos passageiros'))[0].description).toMatch(/satisfação dos passageiros/);
    expect(topicActions(t('Gestão e qualidade de fornecedores'))).toHaveLength(1);
  });
  it('material nas duas dimensões: prioridade alta e situação descrita', () => {
    const [s] = suggestionsForTopic(t('Prevenção de acidentes de trânsito'), { status: 'AMBAS', impact: d(4.6, 10, 'Crítica'), financial: d(4.2, 10, 'Alta') });
    expect(s.priority).toBe('ALTA');
    expect(s.description).toMatch(/direção defensiva/);
    expect(s.opportunity).toMatch(/duas dimensões.*crítica/);
  });
  it('só financeira: inclui avaliação do efeito financeiro', () => {
    const list = suggestionsForTopic(t('Custos operacionais', 'GOVERNANCA'), { status: 'FINANCEIRA', impact: d(3, 10), financial: d(4.3, 10) });
    expect(list.some((x) => /efeito financeiro/.test(x.description))).toBe(true);
  });
  it('abaixo do limite: monitorar (baixa); pendente: ampliar a consulta', () => {
    expect(suggestionsForTopic(t('Tema'), { status: 'ABAIXO', impact: d(2, 10), financial: d(2, 10) })[0]).toMatchObject({ priority: 'BAIXA' });
    expect(suggestionsForTopic(t('Tema'), { status: 'PENDENTE', impact: d(null, 1), financial: d(null, 0) })[0].description).toMatch(/Ampliar a consulta/);
  });
});
