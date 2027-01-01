import { describe, expect, it, vi } from 'vitest';
import { ExtraShiftService } from './extra-shift';

function build(opts: { scheduled?: number; any?: number; extra?: unknown; authorizer?: unknown; existing?: unknown; published?: boolean; mark?: string } = {}) {
  const prisma = {
    user: {
      findFirst: vi.fn().mockImplementation(({ where }) => (where.role ? Promise.resolve(opts.authorizer ?? null) : Promise.resolve({ employeeId: 'emp-1', name: 'Ana' }))),
      findMany: vi.fn().mockResolvedValue([{ id: 'g1', name: 'Gestor', role: { name: 'GESTOR' } }]),
    },
    assignment: {
      count: vi.fn().mockImplementation(({ where }) => Promise.resolve(where.day instanceof Date ? (opts.scheduled ?? 0) : (opts.any ?? 0))),
      findMany: vi.fn().mockResolvedValue([]),
    },
    scheduleMark: {
      findFirst: vi.fn().mockResolvedValue(opts.mark ? { code: opts.mark } : null),
      findMany: vi.fn().mockImplementation(() => Promise.resolve(opts.mark ? [{ driverId: 'emp-1', day: new Date(), code: opts.mark }] : [])),
    },
    extraShift: {
      findFirst: vi.fn().mockResolvedValue(opts.existing ?? opts.extra ?? null),
      upsert: vi.fn().mockImplementation(({ create }) => Promise.resolve({ id: 'x1', ...create })),
      update: vi.fn().mockResolvedValue({}),
    },
    workFront: { count: vi.fn().mockResolvedValue(1) },
    // Escala lançada no app (padrão): função ligada e o mês publicado.
    tenant: {
      findUnique: vi.fn().mockResolvedValue({ scheduleEnabled: true }),
      findFirst: vi.fn().mockResolvedValue({ scheduleLegend: { FE: { label: 'Férias', kind: 'AUSENCIA', color: 'azul' } } }),
    },
    schedulePublication: { findFirst: vi.fn().mockResolvedValue(opts.published === false ? null : { id: 'p1' }) },
  };
  const cls = { get: vi.fn().mockReturnValue('tenant-1') };
  const assignments = { save: vi.fn().mockResolvedValue({}) };
  return { service: new ExtraShiftService(prisma as never, cls as never, assignments as never), prisma, assignments };
}

describe('ExtraShiftService', () => {
  it('mostra folga quando tem escala no mês mas não hoje', async () => {
    const { service } = build({ scheduled: 0, any: 5 });
    const status = await service.workStatusFor('u1');
    expect(status?.status).toBe('FOLGA');
    expect(status?.authorizers).toEqual([{ id: 'g1', name: 'Gestor', role: 'GESTOR' }]);
  });

  it('ausência marcada hoje (férias): folga com a sigla e o nome, mesmo sem escala no mês', async () => {
    const now = new Date();
    const { service, prisma } = build({ scheduled: 0, any: 0, mark: 'FE' });
    prisma.scheduleMark.findMany.mockResolvedValue([{ driverId: 'emp-1', day: new Date(`${(await service.workStatusFor('u1', now))!.day}T00:00:00Z`), code: 'FE' }]);
    const status = await service.workStatusFor('u1', now);
    expect(status?.status).toBe('FOLGA');
    expect(status?.absence).toEqual({ code: 'FE', label: 'Férias' });
    expect((await build({ scheduled: 0, any: 5 }).service.workStatusFor('u1'))?.absence).toBeNull();
  });

  it('não aceita aviso de quem já está escalado hoje', async () => {
    const { service } = build({ scheduled: 1 });
    await expect(service.declare({ authorizerId: 'g1', reason: 'COBRIR_FALTA' }, 'u1')).rejects.toThrow('já está na escala');
  });

  it('grava o aviso pendente com o nome de quem liberou', async () => {
    const { service, prisma } = build({ authorizer: { id: 'g1', name: 'Gestor' } });
    const result = await service.declare({ authorizerId: 'g1', reason: 'COBRIR_FALTA', note: ' cobrir o João ' }, 'u1');
    expect(result.status).toBe('PENDENTE');
    expect(prisma.extraShift.upsert.mock.calls[0][0].create).toMatchObject({ authorizerName: 'Gestor', reason: 'COBRIR_FALTA', note: 'cobrir o João', status: 'PENDENTE' });
  });

  it('confirmar grava a escala do dia (com a conferência legal) e marca o aviso', async () => {
    const pending = { id: 'x1', day: new Date('2026-12-08T00:00:00Z'), driverId: 'emp-1', workFrontId: 'f1', reason: 'COBRIR_FALTA', authorizerName: 'Gestor', note: null, status: 'PENDENTE' };
    const { service, prisma, assignments } = build({ existing: pending });
    await service.confirm('x1', { shiftStart: '07:00', shiftEnd: '16:00' }, 'u2');
    expect(assignments.save.mock.calls[0][0]).toMatchObject({ day: '2026-12-08', driverId: 'emp-1', workFrontId: 'f1', shiftStart: '07:00' });
    expect(prisma.extraShift.update.mock.calls[0][0].data.status).toBe('CONFIRMADO');
  });
});

describe('minha semana', () => {
  it('começa na segunda-feira', async () => {
    const { mondayOf } = await import('./extra-shift');
    expect(mondayOf('2026-12-09')).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
  });

  it('sem a escala lançada no app, não mostra escalado nem folga', async () => {
    const { service } = build({ any: 3, published: false });
    expect(await service.workStatusFor('u1')).toBeNull();
  });
});
