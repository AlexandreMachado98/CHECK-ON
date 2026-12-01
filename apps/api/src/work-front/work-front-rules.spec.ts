import { describe, expect, it } from 'vitest';
import { cleanFrontName, nameTaken, plainFrontName } from './work-front-rules';

describe('Frente de trabalho — regras', () => {
  it('limpa o nome: espaços e tamanho', () => {
    expect(cleanFrontName('  Pátio   Sul ')).toBe('Pátio Sul');
    expect(cleanFrontName(undefined)).toBe('');
    expect(cleanFrontName('x'.repeat(200))).toHaveLength(80);
  });

  it('compara sem acento, caixa nem espaço repetido', () => {
    expect(plainFrontName('  Pátio   SUL ')).toBe('patio sul');
    expect(nameTaken('patio sul', [{ id: 'a', name: 'Pátio Sul' }])).toBe(true);
    expect(nameTaken('Pátio Norte', [{ id: 'a', name: 'Pátio Sul' }])).toBe(false);
  });

  it('ao renomear, a própria frente não conta como repetida', () => {
    const others = [{ id: 'a', name: 'Pátio Sul' }, { id: 'b', name: 'Porto' }];
    expect(nameTaken('PÁTIO SUL', others, 'a')).toBe(false); // só mudou a caixa da própria frente
    expect(nameTaken('Porto', others, 'a')).toBe(true);
  });
});
