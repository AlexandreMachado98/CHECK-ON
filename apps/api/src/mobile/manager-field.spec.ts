import { describe, expect, it, vi } from 'vitest';
import { ManagerFieldController } from './manager-field';

const req = { user: { id: 'u1', channel: 'app-pw' } } as never;

describe('Ações de campo do gestor no app', () => {
  it('cobrir falta: devolve a lista de quem pode cobrir (até 150)', async () => {
    const candidates = vi.fn().mockResolvedValue(Array.from({ length: 200 }, (_, i) => ({ id: `e${i}` })));
    const c = new ManagerFieldController({ candidates } as never, {} as never, {} as never);
    const out = await c.cover({ dia: '2026-12-16', inicio: '07:00', fim: '16:00' }, req);
    expect(candidates).toHaveBeenCalledWith('2026-12-16', '07:00', '16:00');
    expect(out.candidates).toHaveLength(150);
  });

  it('manutenção e trecho de rota usam as mesmas regras do portal', async () => {
    const createRecord = vi.fn().mockResolvedValue({ id: 'r1' });
    const managerEdit = vi.fn().mockResolvedValue({});
    const c = new ManagerFieldController({} as never, { createRecord } as never, { managerEdit } as never);
    await c.maintenanceRecord({ vehicleId: 'v', planId: 'p', performedAt: '2026-12-16', km: 1000 } as never, req);
    expect(createRecord).toHaveBeenCalledWith(expect.objectContaining({ planId: 'p', km: 1000 }), { id: 'u1' });
    await expect(c.editLeg('l1', { startKm: 1, startedAt: 'x', note: 'motivo' } as never, req)).resolves.toEqual({ ok: true });
    expect(managerEdit).toHaveBeenCalledWith('l1', expect.objectContaining({ note: 'motivo' }), 'u1');
  });
});
