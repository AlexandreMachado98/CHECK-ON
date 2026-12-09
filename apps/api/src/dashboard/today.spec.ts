import { describe, expect, it } from 'vitest';
import { departuresByHour, localHour } from './today';

describe('painel do dia', () => {
  it('hora local no fuso da empresa', () => {
    expect(localHour(new Date('2026-12-08T10:30:00Z'), 'America/Sao_Paulo')).toBe(7);
  });

  it('saídas por hora', () => {
    const out = departuresByHour([new Date('2026-12-08T06:10:00Z'), new Date('2026-12-08T06:50:00Z'), new Date('2026-12-08T09:05:00Z')], 'America/Sao_Paulo');
    expect(out[3]).toBe(2);
    expect(out[6]).toBe(1);
    expect(out.reduce((a, b) => a + b, 0)).toBe(3);
  });
});
