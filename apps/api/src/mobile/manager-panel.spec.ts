import { describe, expect, it } from 'vitest';
import { assertManagerSession, kmDriven } from './manager-panel';

describe('Aba Gestão do app', () => {
  it('soma só os trechos fechados com km coerente', () => {
    expect(kmDriven([{ startKm: 100, endKm: 150 }, { startKm: 200, endKm: null }, { startKm: 300, endKm: 290 }])).toBe(50);
  });
  it('sessão do app sem senha não abre a gestão', () => {
    expect(() => assertManagerSession({ channel: 'app' })).toThrow('senha do portal');
    expect(() => assertManagerSession({ channel: 'app-pw' })).not.toThrow();
    expect(() => assertManagerSession({ channel: null })).not.toThrow();
  });
});
