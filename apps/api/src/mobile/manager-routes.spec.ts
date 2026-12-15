import { describe, expect, it, vi } from 'vitest';
import { ManagerRoutesService, periodFrom, routeDays, routeStatus } from './manager-routes';

const row = (id: string, driver: string, km: number | null, status: 'OPEN' | 'DONE' = 'DONE') => ({
  id, tripId: 't' + id, day: '2026-12-15', startedAt: new Date(), endedAt: status === 'DONE' ? new Date() : null, startKm: 100, endKm: km == null ? null : 100 + km,
  kmDriven: km, status, routeLabel: 'Base → Obra', editedByName: null, editNote: null,
  vehicle: { id: 'v', plate: 'ABC1D23', prefix: '12' }, workFront: null, driver: { id: driver, name: driver.toUpperCase() }, checklist: { done: true },
});

describe('Rotas do gestor no app', () => {
  it('período e situação aceitos (o resto vira o padrão)', () => {
    expect(routeDays('30')).toBe(30);
    expect(routeDays('5')).toBe(7);
    expect(routeStatus('OPEN')).toBe('OPEN');
    expect(routeStatus('x')).toBe('ALL');
  });

  it('período termina hoje: 7 dias começam 6 dias antes', () => {
    expect(periodFrom(7, '2026-12-15')).toBe('2026-12-09');
    expect(periodFrom(1, '2026-03-01')).toBe('2026-03-01');
  });

  it('histórico: mais recentes primeiro, total de km e motoristas por km', async () => {
    const report = vi.fn().mockResolvedValue({ truncated: false, rows: [row('1', 'ana', 10), row('2', 'bia', 30), row('3', 'ana', null, 'OPEN')] });
    const out = await new ManagerRoutesService({} as never, { report } as never, {} as never).history(7, 'ALL', '2026-12-15');
    expect(report.mock.calls[0][0]).toMatchObject({ from: '2026-12-09', to: '2026-12-15', status: 'ALL' });
    expect(out.rows.map((r) => r.id)).toEqual(['3', '2', '1']);
    expect(out.totalKm).toBe(40);
    expect(out.open).toBe(1);
    expect(out.drivers[0]).toEqual({ name: 'BIA', km: 30, legs: 1 });
    expect(out.rows[0].vehicle).toBe('ABC1D23 · 12');
  });

  it('corrigir km de trecho aberto é recusado (use fechar rota)', async () => {
    const prisma = { routeLeg: { findFirst: vi.fn().mockResolvedValue({ startedAt: new Date(), endedAt: null }) } };
    await expect(new ManagerRoutesService(prisma as never, {} as never, {} as never).fixLegKm('l', { startKm: 1, endKm: 2, note: 'errado' }, 'u')).rejects.toThrow('aberta');
  });

  it('corrigir km de trecho encerrado mantém os horários', async () => {
    const startedAt = new Date('2026-12-15T08:00:00Z'); const endedAt = new Date('2026-12-15T09:00:00Z');
    const managerEdit = vi.fn().mockResolvedValue({});
    const prisma = { routeLeg: { findFirst: vi.fn().mockResolvedValue({ startedAt, endedAt }) } };
    await new ManagerRoutesService(prisma as never, { managerEdit } as never, {} as never).fixLegKm('l', { startKm: 100, endKm: 150, note: 'digitou errado' }, 'u');
    expect(managerEdit).toHaveBeenCalledWith('l', { startKm: 100, endKm: 150, startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), note: 'digitou errado' }, 'u');
  });
});
