import { describe, expect, it } from 'vitest';
import { readableReason } from './submission-issues';

describe('readableReason', () => {
  it('troca os códigos internos de itens removidos por uma frase só', () => {
    const old = 'O item 85a13d2c-93a7-4e07-8901-c9f34fa75fab não pertence a este template. O item e8bca319-fc7b-46a3-a275-678eb598a476 não pertence a este template.';
    const text = readableReason(old);
    expect(text).toMatch(/^2 respostas são de itens que não existem mais neste modelo/);
    expect(text).not.toMatch(/85a13d2c/);
  });

  it('mantém o resto da mensagem e não mexe em avisos comuns', () => {
    expect(readableReason('O item 85a13d2c-93a7-4e07-8901-c9f34fa75fab não pertence a este template. Foto obrigatória.')).toMatch(/refazer a inspeção\. Foto obrigatória\.$/);
    expect(readableReason('km menor que o último registro')).toBe('km menor que o último registro');
  });
});
