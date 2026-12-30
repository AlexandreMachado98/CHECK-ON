import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AssignmentService, clean, dayDate, daysInRange, monthDays, realization } from './assignment';

const ids = { driver: '11111111-1111-4111-8111-111111111111', vehicle: '33333333-3333-4333-8333-333333333333', front: '66666666-6666-4666-8666-666666666666' };

function build(opts: { busy?: unknown[]; driver?: unknown; vehicle?: unknown; front?: unknown; source?: unknown[]; existing?: unknown[]; account?: unknown; row?: unknown } = {}) {
  const prisma = {
    employee: { findFirst: vi.fn().mockResolvedValue('driver' in opts ? opts.driver : { id: ids.driver }), findMany: vi.fn().mockResolvedValue([]) },
    vehicle: { findFirst: vi.fn().mockResolvedValue('vehicle' in opts ? opts.vehicle : { fleet: { unitId: 'u1' } }) },
    workFront: { findFirst: vi.fn().mockResolvedValue('front' in opts ? opts.front : { unitId: 'u1' }) },
    user: { findFirst: vi.fn().mockResolvedValue('account' in opts ? opts.account : { name: 'Gestor Ana', employeeId: ids.driver }) },
    assignment: {
      upsert: vi.fn(({ create }) => Promise.resolve({ id: 'a1', ...create })),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      // Veículo já usado no dia (busca com o nome do motorista) responde à parte; o resto segue a fila.
      findMany: ((queue) => vi.fn((args?: { select?: { driver?: unknown } }) => (args?.select?.driver ? Promise.resolve(opts.busy ?? []) : queue())))(
        vi.fn().mockResolvedValue([]).mockResolvedValueOnce(opts.source ?? []).mockResolvedValueOnce(opts.existing ?? []),
      ),
      findFirst: vi.fn().mockResolvedValue(opts.row ?? null),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    scheduleMark: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  const cls = { get: vi.fn().mockReturnValue('t1') };
  return { service: new AssignmentService(prisma as never, cls as never), prisma };
}

describe('Escala do dia', () => {
  it('situação: não saiu, saiu com o veículo escalado (mesmo depois de trocar) ou com outro', () => {
    expect(realization('v1', []).state).toBe('NAO_SAIU');
    const at = new Date('2026-12-07T10:00:00Z');
    expect(realization('v1', [{ vehicleId: 'v2', startedAt: at }, { vehicleId: 'v1', startedAt: at }])).toMatchObject({ state: 'SAIU', vehicleId: 'v2' });
    expect(realization('v1', [{ vehicleId: 'v2', startedAt: at }]).state).toBe('OUTRO_VEICULO');
    expect(realization(null, [{ vehicleId: 'v2', startedAt: at }]).state).toBe('SAIU');
    expect(clean('  Pátio   Sul ', 120)).toBe('Pátio Sul');
    expect(clean('   ', 120)).toBeNull();
  });

  it('grava a escala do motorista no dia, com quem alterou', async () => {
    const { service, prisma } = build();
    await service.save({ day: '2026-12-08', driverId: ids.driver, vehicleId: ids.vehicle, workFrontId: ids.front, destinationName: ' Obra  Norte ' }, 'u1');
    const call = prisma.assignment.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ tenantId_day_driverId: { tenantId: 't1', day: dayDate('2026-12-08'), driverId: ids.driver } });
    expect(call.create).toMatchObject({ vehicleId: ids.vehicle, workFrontId: ids.front, destinationName: 'Obra Norte', notes: null, updatedByName: 'Gestor Ana' });
  });

  it('tudo vazio apaga a escala do dia; frente de outro contrato e veículo inativo são recusados', async () => {
    const empty = build();
    expect(await empty.service.save({ day: '2026-12-08', driverId: ids.driver, destinationName: '  ' }, 'u1')).toEqual({ removed: true });
    expect(empty.prisma.assignment.upsert).not.toHaveBeenCalled();
    await expect(build({ front: { unitId: 'outro' } }).service.save({ day: '2026-12-08', driverId: ids.driver, vehicleId: ids.vehicle, workFrontId: ids.front }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(build({ vehicle: null }).service.save({ day: '2026-12-08', driverId: ids.driver, vehicleId: ids.vehicle }, 'u1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(build({ driver: null }).service.save({ day: '2026-12-08', driverId: ids.driver, notes: 'x' }, 'u1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('copiar do dia anterior não sobrescreve quem já tem escala no dia', async () => {
    const source = [
      { driverId: 'd1', vehicleId: 'v1', workFrontId: null, destinationName: 'Obra', notes: null },
      { driverId: 'd2', vehicleId: 'v2', workFrontId: null, destinationName: null, notes: null },
    ];
    const { service, prisma } = build({ source, existing: [{ driverId: 'd2' }] });
    expect(await service.copy({ from: '2026-12-07', to: '2026-12-08' }, 'u1')).toEqual({ copied: 1, kept: 1, blocked: 0 });
    expect(prisma.assignment.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ driverId: 'd1', vehicleId: 'v1', day: dayDate('2026-12-08'), destinationName: 'Obra' }),
    ]);
    await expect(build().service.copy({ from: '2026-12-07', to: '2026-12-07' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('para o app: a escala de hoje do motorista, sem veículo ou frente desativados', async () => {
    const { service } = build({
      row: { destinationName: 'Obra', notes: 'Levar EPI', vehicle: { id: 'v1', plate: 'ABC1D23', prefix: 'P-1', isActive: true }, workFront: { id: 'f1', name: 'Norte', isActive: false } },
    });
    const today = await service.todayFor('u1', new Date('2026-12-07T15:00:00Z'));
    expect(today).toMatchObject({ day: '2026-12-07', vehicleId: 'v1', vehicleLabel: 'ABC1D23 · P-1', workFrontId: null, workFrontName: null, destinationName: 'Obra', notes: 'Levar EPI' });
    expect(await build({ account: { employeeId: null } }).service.todayFor('u1')).toBeNull();
  });

  it('período: só os dias da semana escolhidos, no máximo 62 dias; o mês tem os dias certos', () => {
    // Dezembro/2026 começa numa terça. Segunda a sábado = 1..6.
    const days = daysInRange('2026-12-01', '2026-12-07', [1, 2, 3, 4, 5, 6]);
    expect(days).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07']);
    expect(() => daysInRange('2026-12-10', '2026-12-01', [1])).toThrow('Período inválido');
    expect(() => daysInRange('2026-01-01', '2026-04-01', [1])).toThrow('longo demais');
    expect(monthDays('2026-02')).toHaveLength(28);
    expect(monthDays('2028-02')).toHaveLength(29);
    expect(monthDays('2026-12')[30]).toBe('2026-12-31');
  });

  it('escala do mês: preenche só os dias vazios, ou substitui tudo com "substituir"', async () => {
    const base = { driverId: ids.driver, from: '2026-12-01', to: '2026-12-05', weekdays: [1, 2, 3, 4, 5, 6], vehicleId: ids.vehicle, destinationName: 'Obra' };
    const keep = build({ source: [{ day: dayDate('2026-12-02') }] });
    expect(await keep.service.bulk(base, 'u1')).toMatchObject({ saved: 4, kept: 1, removed: 0 });
    expect(keep.prisma.assignment.createMany.mock.calls[0][0].data.map((r: { day: Date }) => r.day.toISOString().slice(0, 10))).toEqual(['2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(keep.prisma.assignment.deleteMany).not.toHaveBeenCalled();

    const replace = build({ source: [{ day: dayDate('2026-12-02') }] });
    expect(await replace.service.bulk({ ...base, overwrite: true }, 'u1')).toMatchObject({ saved: 5, kept: 0, removed: 0 });
    expect(replace.prisma.assignment.deleteMany).toHaveBeenCalled();
  });

  it('limpar o período apaga a escala do motorista nesses dias; sem nada escolhido é recusado', async () => {
    const { service, prisma } = build();
    prisma.assignment.deleteMany.mockResolvedValueOnce({ count: 3 });
    expect(await service.bulk({ driverId: ids.driver, from: '2026-12-01', to: '2026-12-03', weekdays: [0, 1, 2, 3, 4, 5, 6], clear: true }, 'u1')).toEqual({ saved: 0, kept: 0, removed: 3 });
    await expect(build().service.bulk({ driverId: ids.driver, from: '2026-12-01', to: '2026-12-03', weekdays: [1] }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('escala fora da lei: 409 com os problemas, a lei e as penalidades; com o risco assumido e justificativa, grava', async () => {
    // Já trabalha de 01 a 06/12 (seg a sáb... 01/12 é terça): o dia 07 seria o 7º seguido.
    const worked = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].map((d) => ({ day: dayDate(d), shiftStart: '07:00', shiftEnd: '16:00' }));
    const day = { day: '2026-12-07', driverId: ids.driver, vehicleId: ids.vehicle, shiftStart: '07:00', shiftEnd: '16:00' };
    const blocked = build({ source: worked });
    const error = await blocked.service.save(day, 'u1').catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: 'LEGAL_RISK', issues: [expect.objectContaining({ code: 'SEM_FOLGA_7_DIAS', severity: 'ERRO' })] });
    expect(error.getResponse().rules[0]).toMatchObject({ code: 'SEM_FOLGA_7_DIAS', law: expect.stringContaining('Lei 605/1949'), penalty: expect.stringContaining('dobro') });
    expect(blocked.prisma.assignment.upsert).not.toHaveBeenCalled();

    await expect(build({ source: worked }).service.save({ ...day, acceptRisk: true, riskNote: 'curto' }, 'u1')).rejects.toThrow('justificativa');
    const accepted = build({ source: worked });
    const res = await accepted.service.save({ ...day, acceptRisk: true, riskNote: 'Cobertura de férias, folga compensada dia 09' }, 'u1');
    expect(accepted.prisma.assignment.upsert.mock.calls[0][0].create).toMatchObject({ riskNote: 'Cobertura de férias, folga compensada dia 09', riskAcceptedBy: 'Gestor Ana', shiftStart: '07:00' });
    expect(res.riskAccepted.map((i: { code: string }) => i.code)).toContain('SEM_FOLGA_7_DIAS');
  });
});

describe('veículo com dois motoristas', () => {
  const day = { day: '2026-12-07', driverId: ids.driver, vehicleId: ids.vehicle, shiftStart: '07:00', shiftEnd: '16:00' };

  it('recusa o veículo que já está com outro motorista no mesmo horário', async () => {
    const { service, prisma } = build({ busy: [{ shiftStart: '06:00', shiftEnd: '15:00', driver: { name: 'Beto' } }] });
    await expect(service.save(day, 'u1')).rejects.toThrow('já está com Beto nesse dia das 06:00 às 15:00');
    expect(prisma.assignment.upsert).not.toHaveBeenCalled();
  });

  it('dia e noite no mesmo veículo pode', async () => {
    const { service, prisma } = build({ busy: [{ shiftStart: '16:00', shiftEnd: '04:00', driver: { name: 'Beto' } }] });
    await service.save(day, 'u1');
    expect(prisma.assignment.upsert).toHaveBeenCalled();
  });

  it('definir no mês: recusa e diz os dias em que o veículo já está com outro', async () => {
    const busy = [{ day: dayDate('2026-12-03'), shiftStart: '07:00', shiftEnd: '16:00', driver: { name: 'Beto' } }, { day: dayDate('2026-12-04'), shiftStart: '19:00', shiftEnd: '07:00', driver: { name: 'Caio' } }];
    const { service, prisma } = build({ busy });
    const dto = { driverId: ids.driver, from: '2026-12-01', to: '2026-12-05', weekdays: [0, 1, 2, 3, 4, 5, 6], vehicleId: ids.vehicle, shiftStart: '08:00', shiftEnd: '17:00' };
    const err = await service.bulk(dto as never, 'u1').catch((e) => e);
    expect(err.getStatus()).toBe(409);
    expect(err.message).toContain('03/12 com Beto (07:00–16:00)');
    expect(err.message).not.toContain('Caio');
    expect(prisma.assignment.createMany).not.toHaveBeenCalled();
  });

  it('cruzamento de turnos', async () => {
    const { shiftsOverlap } = await import('./assignment');
    expect(shiftsOverlap({ start: '07:00', end: '19:00' }, { start: '19:00', end: '07:00' })).toBe(false);
    expect(shiftsOverlap({ start: '07:00', end: '16:00' }, { start: null, end: null })).toBe(true);
    expect(shiftsOverlap({ start: '22:00', end: '06:00' }, { start: '23:00', end: '05:00' })).toBe(true);
  });
});

describe('continuar a escala do mês anterior', () => {
  const nov = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
  const shift = { start: '03:00', end: '11:20', vehicleId: null, workFrontId: null, destinationName: null };

  it('acha o ciclo 5x1 e continua a contagem no mês novo', async () => {
    const { detectPeriod, sourceDay } = await import('./assignment');
    // 5x1: folga a cada 6 dias (dias 6, 12, 18, 24, 30 de novembro).
    const map = new Map(nov.map((d, i) => [d, (i + 1) % 6 === 0 ? null : shift]));
    expect(detectPeriod(nov, map)).toBe(6);
    // 30/11 foi folga: 1/12 repete 25/11 (1º dia de trabalho do ciclo) e 6/12 repete 30/11 (folga).
    expect(sourceDay('2026-12-01', '2026-11-30', 6)).toBe('2026-11-25');
    expect(map.get(sourceDay('2026-12-06', '2026-11-30', 6))).toBeNull();
  });

  it('1x1 alterna dia sim, dia não', async () => {
    const { detectPeriod } = await import('./assignment');
    const map = new Map(nov.map((d, i) => [d, i % 2 === 0 ? shift : null]));
    expect(detectPeriod(nov, map)).toBe(2);
  });

  it('5x2 segue a semana', async () => {
    const { detectPeriod, sourceDay } = await import('./assignment');
    const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
    const map = new Map(nov.map((d) => [d, weekday(d) === 0 || weekday(d) === 6 ? null : shift]));
    expect(detectPeriod(nov, map)).toBe(7);
    expect(weekday(sourceDay('2026-12-07', '2026-11-30', 7))).toBe(weekday('2026-12-07'));
  });

  it('férias no fim do mês anterior: o ciclo passa por cima e o mês novo continua a escala, sem repetir a ausência', async () => {
    const { detectPeriod, knownSourceDay, sourceDay } = await import('./assignment');
    // 4x2 (ciclo de 6 dias, folga nos dias 5, 6, 11, 12...), com férias de 20 a 30/11 (sem escala nesses dias).
    const vacation = new Set(nov.slice(19));
    const map = new Map(nov.map((d, i) => [d, vacation.has(d) || i % 6 >= 4 ? null : shift]));
    expect(detectPeriod(nov, map)).toBeNull(); // as férias pareciam folga e quebravam o ciclo
    expect(detectPeriod(nov, map, vacation)).toBe(6);
    // 1/12 cairia em 25/11 (férias): volta um ciclo, 19/11 (trabalho no 4x2).
    expect(sourceDay('2026-12-01', '2026-11-30', 6)).toBe('2026-11-25');
    expect(knownSourceDay('2026-12-01', '2026-11-30', 6, vacation, nov[0])).toBe('2026-11-19');
    expect(map.get(knownSourceDay('2026-12-01', '2026-11-30', 6, vacation, nov[0])!)).toEqual(shift);
    // Sem dia conhecido no mês anterior: sem fonte.
    expect(knownSourceDay('2026-12-01', '2026-11-30', 6, new Set(nov), nov[0])).toBeNull();
  });

  it('sem escala no mês anterior não há ciclo', async () => {
    const { detectPeriod } = await import('./assignment');
    expect(detectPeriod(nov, new Map())).toBeNull();
  });
});

describe('escala automática', () => {
  const dec = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
  const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();

  it('5x2 no fim de semana folga sábado e domingo', async () => {
    const { autoWorkDays } = await import('./assignment');
    const work = autoWorkDays(dec, '5X2', 0, false);
    expect(work.every((d) => wd(d) !== 0 && wd(d) !== 6)).toBe(true);
    expect(work.length).toBe(23);
  });

  it('5x2 espalhado: cada motorista folga em dias diferentes', async () => {
    const { autoWorkDays } = await import('./assignment');
    // Mesma semana (07 a 13/12): duas folgas para cada um, em dias diferentes (a folga gira de semana para semana).
    const week = dec.slice(6, 13);
    const a = week.filter((d) => !autoWorkDays(dec, '5X2', 0, true).includes(d)).map(wd);
    const b = week.filter((d) => !autoWorkDays(dec, '5X2', 1, true).includes(d)).map(wd);
    expect(a.length).toBe(2);
    expect(a.join()).not.toBe(b.join());
  });

  it('1x1 alterna e a dupla se completa', async () => {
    const { autoWorkDays } = await import('./assignment');
    const a = autoWorkDays(dec, '1X1', 0, true);
    const b = autoWorkDays(dec, '1X1', 1, true);
    expect(a.length + b.length).toBe(31);
    expect(a.some((d) => b.includes(d))).toBe(false);
  });

  it('5x1 folga um a cada seis dias', async () => {
    const { autoWorkDays } = await import('./assignment');
    expect(autoWorkDays(dec, '5X1', 0, true).length).toBe(26);
  });
});

describe('Dias de trabalho do colaborador no mês', () => {
  const days = (rows: { day: Date }[]) => rows.map((r) => r.day.toISOString().slice(0, 10));
  const base = { driverId: ids.driver, month: '2026-12', from: '2026-12-01', shiftStart: '07:00', shiftEnd: '16:00' };

  it('dias marcados viram trabalho; os desmarcados que tinham escala ficam de folga; os que já tinham ficam como estão', async () => {
    const had = [{ day: dayDate('2026-12-02'), shiftStart: '06:00', shiftEnd: '15:00', breakStart: null, breakEnd: null }, { day: dayDate('2026-12-03'), shiftStart: '06:00', shiftEnd: '15:00', breakStart: null, breakEnd: null }];
    const { service, prisma } = build({ source: had });
    const r = await service.setWorkDays({ ...base, workDays: ['2026-12-01', '2026-12-02', '2026-12-04'] }, 'u1');
    expect(r).toMatchObject({ created: 2, updated: 0, removed: 1 });
    expect(days(prisma.assignment.createMany.mock.calls[0][0].data)).toEqual(['2026-12-01', '2026-12-04']);
    expect(prisma.assignment.createMany.mock.calls[0][0].data[0]).toMatchObject({ shiftStart: '07:00', shiftEnd: '16:00', updatedByName: 'Gestor Ana' });
    expect(prisma.assignment.deleteMany.mock.calls[0][0].where.day.in.map((d: Date) => d.toISOString().slice(0, 10))).toEqual(['2026-12-03']);
    expect(prisma.assignment.updateMany).not.toHaveBeenCalled();
  });

  it('com "usar também nos dias que já tinham", troca o horário deles', async () => {
    const had = [{ day: dayDate('2026-12-02'), shiftStart: '06:00', shiftEnd: '15:00', breakStart: null, breakEnd: null }];
    const { service, prisma } = build({ source: had });
    expect(await service.setWorkDays({ ...base, workDays: ['2026-12-02'], applyToKept: true }, 'u1')).toMatchObject({ created: 0, updated: 1, removed: 0 });
    expect(prisma.assignment.updateMany.mock.calls[0][0].data).toMatchObject({ shiftStart: '07:00', shiftEnd: '16:00' });
  });

  it('recusa dia fora do mês, dia com ausência marcada e dia novo sem horário', async () => {
    await expect(build().service.setWorkDays({ ...base, workDays: ['2027-01-02'] }, 'u1')).rejects.toThrow('fora do período');
    await expect(build().service.setWorkDays({ ...base, from: '2026-12-10', workDays: ['2026-12-05'] }, 'u1')).rejects.toThrow('fora do período');
    const marked = build();
    marked.prisma.scheduleMark.findMany.mockResolvedValue([{ driverId: ids.driver, day: dayDate('2026-12-05') }]);
    await expect(marked.service.setWorkDays({ ...base, workDays: ['2026-12-05'] }, 'u1')).rejects.toThrow('ausência marcada');
    await expect(build().service.setWorkDays({ ...base, shiftStart: null, shiftEnd: null, workDays: ['2026-12-05'] }, 'u1')).rejects.toThrow('horário do turno');
    await expect(build({ driver: null }).service.setWorkDays({ ...base, workDays: [] }, 'u1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('nada mudou: não grava nada', async () => {
    const had = [{ day: dayDate('2026-12-02'), shiftStart: '07:00', shiftEnd: '16:00', breakStart: null, breakEnd: null }];
    const { service, prisma } = build({ source: had });
    expect(await service.setWorkDays({ ...base, workDays: ['2026-12-02'] }, 'u1')).toMatchObject({ created: 0, updated: 0, removed: 0 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('fora da lei (sete dias seguidos): 409 com os problemas, sem gravar', async () => {
    const { service, prisma } = build();
    const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'];
    const err = await service.setWorkDays({ ...base, workDays: week }, 'u1').catch((e) => e);
    expect(err.getStatus?.()).toBe(409);
    expect(err.getResponse().code).toBe('LEGAL_RISK');
    expect(prisma.assignment.createMany).not.toHaveBeenCalled();
  });
});
