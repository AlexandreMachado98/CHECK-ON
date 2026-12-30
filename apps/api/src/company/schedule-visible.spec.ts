import { describe, expect, it, vi } from 'vitest';
import { scheduleTabVisibleInApp, scheduleVisibleInApp } from './company-settings';

const client = (enabled: boolean, published: boolean) => ({
  tenant: { findUnique: vi.fn().mockResolvedValue({ scheduleEnabled: enabled }) },
  schedulePublication: { findFirst: vi.fn().mockResolvedValue(published ? { id: 'p' } : null) },
});

describe('Escala no app do colaborador', () => {
  it('só aparece com a função ligada E o mês lançado pelo gestor', async () => {
    expect(await scheduleVisibleInApp(client(true, true), 't1', '2026-12-16')).toBe(true);
    expect(await scheduleVisibleInApp(client(true, false), 't1', '2026-12-16')).toBe(false);
    expect(await scheduleVisibleInApp(client(false, true), 't1', '2026-12-16')).toBe(false);
    expect(await scheduleVisibleInApp(client(true, true), null, '2026-12-16')).toBe(false);
  });

  it('procura o lançamento do mês do dia', async () => {
    const c = client(true, true);
    await scheduleVisibleInApp(c, 't1', '2027-01-05');
    expect(c.schedulePublication.findFirst.mock.calls[0][0].where).toEqual({ tenantId: 't1', month: '2027-01' });
  });

  it('aba Escala: aparece com o mês de hoje ou um seguinte lançado (janeiro lançado em 30/12)', async () => {
    const c = client(true, true);
    expect(await scheduleTabVisibleInApp(c, 't1', '2026-12-30')).toBe(true);
    expect(c.schedulePublication.findFirst.mock.calls[0][0].where).toEqual({ tenantId: 't1', month: { gte: '2026-12' } });
    expect(await scheduleTabVisibleInApp(client(true, false), 't1', '2026-12-30')).toBe(false);
    expect(await scheduleTabVisibleInApp(client(false, true), 't1', '2026-12-30')).toBe(false);
    expect(await scheduleTabVisibleInApp(client(true, true), null, '2026-12-30')).toBe(false);
  });
});
