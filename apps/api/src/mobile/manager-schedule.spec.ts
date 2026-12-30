import { describe, expect, it, vi } from 'vitest';
import { ManagerScheduleService } from './manager-schedule';

describe('Escala pelo app', () => {
  it('semana da equipe: dia com escala traz turno, veículo e frente; dia sem escala é folga', async () => {
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ employeeId: 'sup' }) },
      employee: { findMany: vi.fn().mockResolvedValue([{ id: 'e1', name: 'Ana', matricula: '1', avatar: null, workScale: '5X2' }]) },
      assignment: { findMany: vi.fn().mockResolvedValue([{ driverId: 'e1', day: new Date('2027-03-01T00:00:00Z'), shiftStart: '07:00', shiftEnd: '16:00', vehicleId: 'v1', workFrontId: 'f1', destinationName: null, riskNote: null, vehicle: { plate: 'ABC', prefix: 'SM1' }, workFront: { name: 'Colheita' } }]) },
      vehicle: { findMany: vi.fn().mockResolvedValue([{ id: 'v1', plate: 'ABC', prefix: 'SM1', fleet: { unitId: 'u1' } }]) },
      workFront: { findMany: vi.fn().mockResolvedValue([{ id: 'f1', name: 'Colheita', unitId: 'u1' }]) },
    };
    const out = await new ManagerScheduleService(prisma as never).week('u', '2027-03-01');
    expect(out.scope).toBe('MINHA_EQUIPE');
    expect(out.days.map((d) => d.weekday)).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
    expect(out.drivers[0].days[0]).toMatchObject({ off: false, start: '07:00', vehicle: 'ABC · SM1', front: 'Colheita' });
    expect(out.drivers[0].days[1]).toEqual({ day: '2027-03-02', off: true });
    expect(out.vehicles[0]).toEqual({ id: 'v1', label: 'ABC · SM1', unitId: 'u1' });
  });
});
