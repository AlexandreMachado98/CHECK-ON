import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { TeamDriverService, nextDays, weekdayOf } from './team';

describe('Ficha do motorista (app do supervisor)', () => {
  it('semana: 7 dias a partir de hoje com o dia da semana', () => {
    expect(nextDays('2026-12-30')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']);
    expect(weekdayOf('2026-12-14')).toBe('seg');
  });

  it('monta escala (folga nos dias sem escala), trechos com km e inspeções com problemas', async () => {
    const now = new Date('2026-12-14T15:00:00Z');
    const prisma = {
      employee: { findFirst: vi.fn().mockResolvedValue({ id: 'e1', name: 'Ana', matricula: '1', avatar: '🚚', phone: '67999999999', jobTitle: 'MOTORISTA', workScale: '5X2', cnhExpiresAt: null }) },
      assignment: { findMany: vi.fn().mockResolvedValue([{ day: new Date('2026-12-14T00:00:00Z'), shiftStart: '07:00', shiftEnd: '16:00', destinationName: 'Usina', vehicle: { plate: 'ABC1D23', prefix: 'SM1' }, workFront: { name: 'Colheita' } }]) },
      routeLeg: { findMany: vi.fn().mockResolvedValue([{ id: 'l1', kind: 'IDA', originName: 'Base', destinationName: 'Usina', startKm: 1000, endKm: 1040, startedAt: new Date('2026-12-14T11:00:00Z'), endedAt: new Date('2026-12-14T12:00:00Z'), vehicle: { plate: 'ABC1D23', prefix: null } }]) },
      checklist: { findMany: vi.fn().mockResolvedValue([{ id: 'c1', completedAt: new Date('2026-12-14T10:30:00Z'), templateName: 'Diário', vehicle: { plate: 'ABC1D23', prefix: null }, _count: { answers: 2 } }]) },
      scheduleMark: { findMany: vi.fn().mockResolvedValue([{ tenantId: 't1', day: new Date('2026-12-16T00:00:00Z'), code: 'FER' }]) },
      tenant: { findFirst: vi.fn().mockResolvedValue({ scheduleLegend: { FER: { label: 'Férias', kind: 'AUSENCIA' } } }) },
    };
    const out = await new TeamDriverService(prisma as never).detail('e1', now);
    expect(out.week[0]).toMatchObject({ day: '2026-12-14', off: false, shift: '07:00–16:00', vehicle: 'ABC1D23 · SM1', front: 'Colheita' });
    expect(out.week[1]).toMatchObject({ off: true, absence: null });
    // Ausência marcada na escala: a sigla e o nome da legenda no dia.
    expect(out.week[2]).toMatchObject({ day: '2026-12-16', off: true, absence: { code: 'FER', label: 'Férias' } });
    expect(out.week[0].absence).toBeNull();
    expect(out.legs[0]).toMatchObject({ text: 'Para Usina', kmDriven: 40, open: false });
    expect(out.inspections[0]).toMatchObject({ problems: 2, vehicle: 'ABC1D23' });
  });

  it('colaborador de fora ou inativo: não encontrado', async () => {
    const prisma = { employee: { findFirst: vi.fn().mockResolvedValue(null) } };
    await expect(new TeamDriverService(prisma as never).detail('x')).rejects.toBeInstanceOf(NotFoundException);
  });
});
