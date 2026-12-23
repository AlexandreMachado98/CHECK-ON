import { describe, expect, it } from 'vitest';
import { PREFER_NOT, distribution, isAgree, isYes, ppDiff, questionProblems, rate, roleMap, signature, withPreferNot } from './census-rules';

const rows = (spec: [string[], number][]) => spec.flatMap(([v, n]) => Array.from({ length: n }, () => v));

describe('distribuição com supressão de grupos pequenos', () => {
  const opts = ['A', 'B', 'C', PREFER_NOT];
  it('abstenção e branco não contam como válidas nem como negativa', () => {
    const d = distribution(rows([[['A'], 6], [['B'], 6], [[PREFER_NOT], 3], [[], 2]]), opts, false, 5);
    expect(d).toMatchObject({ respondents: 17, valid: 12, abstentions: 5, insufficient: false });
    expect(d.items.find((i) => i.label === 'A')).toMatchObject({ count: 6, pct: 50 });
    expect(d.items.some((i) => i.label === PREFER_NOT)).toBe(false);
  });
  it('grupo com menos de 5 fica oculto e o menor visível também (supressão complementar)', () => {
    const d = distribution(rows([[['A'], 10], [['B'], 6], [['C'], 2]]), opts, false, 5);
    expect(d.items.find((i) => i.label === 'C')).toMatchObject({ suppressed: true, count: null });
    expect(d.items.find((i) => i.label === 'B')).toMatchObject({ suppressed: true, count: null });
    expect(d.items.find((i) => i.label === 'A')).toMatchObject({ suppressed: false, count: 10 });
  });
  it('menos de k respostas válidas: dados insuficientes, nada exibido', () => {
    const d = distribution(rows([[['A'], 3], [['B'], 1]]), opts, false, 5);
    expect(d.insufficient).toBe(true);
    expect(d.items.every((i) => i.count === null)).toBe(true);
  });
  it('limite mais restritivo configurado', () => {
    const d = distribution(rows([[['A'], 8], [['B'], 7]]), opts, false, 8);
    expect(d.items.find((i) => i.label === 'B')!.suppressed).toBe(true);
  });
  it('múltipla escolha: percentual sobre respondentes válidos (soma pode passar de 100%)', () => {
    const d = distribution(rows([[['A', 'B'], 5], [['A'], 5]]), opts, true, 5);
    expect(d.items.find((i) => i.label === 'A')!.pct).toBe(100);
    expect(d.items.find((i) => i.label === 'B')!.pct).toBe(50);
  });
});

describe('indicadores', () => {
  it('índice de concordância sobre respostas válidas', () => {
    const r = rate(rows([[['Concordo totalmente'], 4], [['Concordo parcialmente'], 2], [['Discordo totalmente'], 5], [[PREFER_NOT], 2]]), isAgree, 5);
    expect(r).toMatchObject({ numerator: 6, valid: 11, abstentions: 2, pct: 54.5, suppressed: false });
  });
  it('grupo contado (ou o restante) menor que k: valor oculto', () => {
    expect(rate(rows([[['Sim'], 3], [['Não'], 9]]), isYes, 5)).toMatchObject({ suppressed: true, pct: null, numerator: null });
    expect(rate(rows([[['Sim'], 9], [['Não'], 2]]), isYes, 5)).toMatchObject({ suppressed: true, pct: null });
    expect(rate(rows([[['Sim'], 10]]), isYes, 5)).toMatchObject({ suppressed: false, pct: 100 });
  });
  it('sim / dados insuficientes', () => {
    expect(rate(rows([[['Sim'], 5], [['Não'], 5]]), isYes, 5).pct).toBe(50);
    expect(rate(rows([[['Sim'], 1], [['Não'], 2]]), isYes, 5)).toMatchObject({ insufficient: true, pct: null });
  });
  it('diferença em pontos percentuais', () => {
    expect(ppDiff(62.5, 50)).toBe(12.5);
    expect(ppDiff(null, 50)).toBeNull();
  });
});

describe('perguntas', () => {
  it('Prefiro não responder garantido nas de escolha', () => {
    expect(withPreferNot('UNICA', ['Sim', 'Não'])).toEqual(['Sim', 'Não', PREFER_NOT]);
    expect(withPreferNot('UNICA', ['Sim', 'prefiro nao responder'])).toHaveLength(2);
    expect(withPreferNot('TEXTO', [])).toEqual([]);
  });
  it('confere id repetido, tipo e alternativas', () => {
    const p = questionProblems([
      { externalId: 'CD01', section: 'S', order: 1, text: 'Pergunta 1', type: 'UNICA', options: ['A', 'B'], required: false },
      { externalId: 'CD01', section: 'S', order: 2, text: 'Pergunta 2', type: 'XX', options: ['A'], required: false },
    ]).join(' ');
    expect(p).toMatch(/repetido/);
    expect(p).toMatch(/tipo/);
    expect(p).toMatch(/duas alternativas/);
  });
  it('papéis pelo pergunta_id e, sem ele, pelo texto', () => {
    const r = roleMap([{ externalId: 'CD09', text: 'x' }, { externalId: 'Q2', text: 'Qual a sua identidade de gênero?' }]);
    expect(r.inclusion?.externalId).toBe('CD09');
    expect(r.gender?.externalId).toBe('Q2');
  });
  it('assinatura muda quando o texto ou as alternativas mudam', () => {
    const a = signature({ type: 'UNICA', text: 'Gênero?', options: ['A', 'B', PREFER_NOT] });
    expect(signature({ type: 'UNICA', text: 'gênero?', options: ['B', 'A'] })).toBe(a);
    expect(signature({ type: 'UNICA', text: 'Gênero?', options: ['A', 'C'] })).not.toBe(a);
  });
});

describe('modelo VISTEC 2027 (CSV da empresa)', () => {
  it('12 perguntas válidas, CD01 a CD12, com os papéis dos indicadores reconhecidos', async () => {
    const { VISTEC_2027_QUESTIONS } = await import('./vistec-2027');
    const qs = VISTEC_2027_QUESTIONS.map((q) => ({ ...q, options: [...q.options] }));
    expect(qs).toHaveLength(12);
    expect(questionProblems(qs)).toEqual([]);
    const roles = roleMap(qs);
    expect(Object.keys(roles).sort()).toEqual(['age', 'area', 'channels', 'discrimination', 'education', 'equality', 'gender', 'inclusion', 'leadership', 'pcd', 'race', 'suggestions']);
    expect(qs.every((q) => q.options.includes(PREFER_NOT))).toBe(true);
    expect(qs[10].options.some((o) => o.includes('parcial'))).toBe(true);
  });
});
