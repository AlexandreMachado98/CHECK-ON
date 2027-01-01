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
      findFirst: vi.fn().mockResolvedValue(null),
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
    expect(status?.absence).toMatchObject({ code: 'FE', label: 'Férias' });
    expect((await build({ scheduled: 0, any: 5 }).service.workStatusFor('u1'))?.absence).toBeNull();
  });

  it('ausência: até quando vai, sem passar de um mês que ainda não foi lançado no app', async () => {
    const now = new Date('2027-01-30T15:00:00Z');
    const { service, prisma } = build({ scheduled: 0, any: 0, mark: 'FE' });
    const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
    // Férias de 30/01 a 03/02; 02/02 ainda FE, 04/02 atestado.
    prisma.scheduleMark.findMany.mockImplementation(({ where }) =>
      Promise.resolve(
        where.day?.gt
          ? [{ day: d('2027-01-31'), code: 'FE' }, { day: d('2027-02-01'), code: 'FE' }, { day: d('2027-02-02'), code: 'FE' }, { day: d('2027-02-03'), code: 'FE' }, { day: d('2027-02-04'), code: 'AT' }]
          : [{ driverId: 'emp-1', day: d('2027-01-30'), code: 'FE' }],
      ),
    );
    expect((await service.workStatusFor('u1', now))?.absence).toEqual({ code: 'FE', label: 'Férias', until: '2027-02-03' });
    // Fevereiro ainda não lançado: para no fim de janeiro.
    prisma.schedulePublication.findFirst.mockImplementation(({ where }) => Promise.resolve(where.month === '2027-01' || where.month?.gte === '2027-01' ? { id: 'p1' } : null));
    expect((await service.workStatusFor('u1', now))?.absence?.until).toBe('2027-01-31');
  });

  it('traz o dia de amanhã (sigla, turno, veículo e frente) para a tela inicial', async () => {
    const now = new Date('2027-02-03T15:00:00Z');
    const { service, prisma } = build({ scheduled: 1 });
    prisma.assignment.findFirst.mockResolvedValue({ code: null, shiftStart: '07:00', shiftEnd: '15:00', destinationName: null, vehicle: { plate: 'ABC1D23', prefix: 'SM1' }, workFront: { name: 'Norte' } });
    prisma.assignment.findMany.mockResolvedValue([{ shiftStart: '07:00', shiftEnd: '15:00' }]);
    const status = await service.workStatusFor('u1', now);
    expect(status?.tomorrow).toEqual({ day: '2027-02-04', working: true, code: 'T', codeLabel: null, absence: false, shiftStart: '07:00', shiftEnd: '15:00', vehicleLabel: 'ABC1D23 · SM1', workFrontName: 'Norte', destinationName: null });
    // Sem escala amanhã: folga; mês de amanhã não lançado no app: nada.
    prisma.assignment.findFirst.mockResolvedValue(null);
    expect((await service.workStatusFor('u1', now))?.tomorrow).toMatchObject({ working: false, code: 'F', codeLabel: 'Folga' });
    prisma.schedulePublication.findFirst.mockImplementation(({ where }) => Promise.resolve(where.month === '2027-02' || where.month?.gte === '2027-02' ? { id: 'p1' } : null));
    const lastDay = await service.workStatusFor('u1', new Date('2027-02-28T15:00:00Z'));
    expect(lastDay?.tomorrow).toBeNull();
    // Último dia do mês sem lançar, com o mês seguinte lançado: só o amanhã (sem situação de hoje).
    prisma.schedulePublication.findFirst.mockImplementation(({ where }) => Promise.resolve(where.month === '2027-03' ? { id: 'p1' } : null));
    prisma.assignment.findFirst.mockResolvedValue({ code: null, shiftStart: '07:00', shiftEnd: '15:00', destinationName: null, vehicle: null, workFront: null });
    const onlyTomorrow = await service.workStatusFor('u1', new Date('2027-02-28T15:00:00Z'));
    expect(onlyTomorrow).toMatchObject({ day: '2027-02-28', status: 'SEM_ESCALA', extraShift: null, tomorrow: { day: '2027-03-01', working: true, shiftStart: '07:00' } });
    // No meio do mês sem lançar: nada.
    expect(await service.workStatusFor('u1', new Date('2027-02-10T15:00:00Z'))).toBeNull();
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
