import { describe, expect, it } from 'vitest';
import { nOf } from './plural';

describe('nOf', () => {
  it('usa o singular só para 1', () => {
    expect(nOf(1, 'resposta', 'respostas')).toBe('1 resposta');
    expect(nOf(0, 'resposta', 'respostas')).toBe('0 respostas');
    expect(nOf(2, 'sugestão', 'sugestões')).toBe('2 sugestões');
  });
});
