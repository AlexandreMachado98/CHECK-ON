import { describe, expect, it } from 'vitest';
import { DEFAULT_BANDS, bandOf, bandsProblem, consolidate, dimension, normalizeTopicRow, suggestTopics } from './esg-rules';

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
