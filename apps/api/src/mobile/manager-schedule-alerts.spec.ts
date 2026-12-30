import { describe, expect, it, vi } from 'vitest';
import { ManagerScheduleService } from './manager-schedule';

const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe('Alertas da escala no app do gestor', () => {
  it('motorista 4x2 com 5 dias seguidos aparece com o alerta de fora da escala', async () => {
    const worked = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'].map((d) => ({ driverId: 'e1', day: day(d), shiftStart: '06:00', shiftEnd: '14:00', breakStart: null, breakEnd: null }));
    const queue = [
      Promise.resolve(worked.map((w) => ({ ...w, vehicleId: null, workFrontId: null, destinationName: null, riskNote: null, vehicle: null, workFront: null }))),
      Promise.resolve(worked),
    ];
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ employeeId: null }) },
      employee: { findMany: vi.fn().mockResolvedValue([{ id: 'e1', name: 'Ana', matricula: null, avatar: null, workScale: '4X2' }, { id: 'e2', name: 'Bia', matricula: null, avatar: null, workScale: '4X2' }]) },
      assignment: {
        // Os horários do mês (siglas dos turnos) vêm de uma consulta com distinct; as outras, a semana e o histórico.
        findMany: vi.fn((args: { distinct?: unknown }) => (args.distinct ? Promise.resolve([]) : queue.shift())),
      },
      scheduleMark: { findMany: vi.fn().mockResolvedValue([]) },
      vehicle: { findMany: vi.fn().mockResolvedValue([]) },
      workFront: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const out = await new ManagerScheduleService(prisma as never).week('u1', '2027-01-04');
    const ana = out.drivers.find((d) => d.driver.id === 'e1')!;
    expect(ana.alerts.map((a) => a.code)).toContain('FORA_DA_ESCALA');
    expect(out.drivers.find((d) => d.driver.id === 'e2')!.alerts).toEqual([]);
  });
});
