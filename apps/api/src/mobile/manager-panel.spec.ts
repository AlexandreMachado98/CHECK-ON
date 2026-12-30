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

describe('Avisos do gestor no celular', () => {
  it('NC grave, trabalho fora da escala e rota esquecida viram avisos com chave única', async () => {
    const { managerAlerts } = await import('./manager-panel');
    const items = managerAlerts({
      ncs: [{ id: 'n1', severity: 'CRITICAL', createdAt: new Date('2026-12-15T10:00:00Z'), text: 'Freio', vehicleLabel: 'ABC · SM1', vehicleBlocked: true }],
      extraShifts: [{ id: 'x1', createdAt: new Date('2026-12-15T09:00:00Z'), driverName: 'Ana', reasonLabel: 'Cobrir falta', authorizerName: 'Gestor' }],
      forgottenRoutes: [{ id: 'r1', startedAt: '2026-12-13T08:00:00.000Z', driver: 'Bia', plate: 'XYZ', place: 'para Usina' }],
    });
    expect(items.map((i) => i.id)).toEqual(['nc:n1', 'extra:x1', 'rota:r1']);
    expect(items[0].title).toBe('NC crítica no ABC · SM1 (bloqueado)');
    expect(items[1].title).toBe('Ana foi chamado para trabalhar');
    expect(items[2].text).toContain('13/12');
  });
});
