import { raiseMileageWhere } from '../common/mileage';
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RouteService, type RouteUser } from './route.service';
import type { RouteLegDto } from './route.dto';

const user: RouteUser = { id: 'u1', tenantId: 't1', role: 'MOTORISTA' };
const ids = { front: '66666666-6666-4666-8666-666666666666', client: '11111111-1111-4111-8111-111111111111', trip: '22222222-2222-4222-8222-222222222222', vehicle: '33333333-3333-4333-8333-333333333333' };
const startedAt = new Date(Date.now() - 2 * 3600_000).toISOString();
const endedAt = new Date(Date.now() - 3600_000).toISOString();

const idaDto = (over: Partial<RouteLegDto> = {}): RouteLegDto => ({
  clientId: ids.client, tripId: ids.trip, vehicleId: ids.vehicle, kind: 'IDA', destinationName: '  Pátio   Sul ', startKm: 1000, startedAt, ...over,
});

function build(opts: { existing?: unknown; account?: unknown; employee?: unknown; vehicle?: unknown; legs?: unknown[]; checklists?: unknown[]; front?: unknown } = {}) {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue('account' in opts ? opts.account : { employeeId: 'e1' }) },
    employee: { findFirst: vi.fn().mockResolvedValue('employee' in opts ? opts.employee : { id: 'e1' }) },
    vehicle: {
      findFirst: vi.fn().mockResolvedValue('vehicle' in opts ? opts.vehicle : { id: ids.vehicle, fleet: { unitId: 'u1' } }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    routeLeg: {
      findFirst: vi.fn().mockResolvedValue(opts.existing ?? null),
      findMany: vi.fn().mockResolvedValue(opts.legs ?? []),
      create: vi.fn(({ data }) => Promise.resolve({ id: 'leg1', ...data })),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    checklist: { findMany: vi.fn().mockResolvedValue(opts.checklists ?? []) },
    submissionIssue: { create: vi.fn().mockResolvedValue({}) },
    workFront: { findFirst: vi.fn().mockResolvedValue('front' in opts ? opts.front : { id: ids.front }) },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  const cls = { get: vi.fn().mockReturnValue('t1') };
  return { service: new RouteService(prisma as never, cls as never), prisma };
}

describe('Rota — gravar trecho', () => {
  it('cria o trecho aberto, com o nome limpo, em nome do motorista logado, e sobe o km do veículo', async () => {
    const { service, prisma } = build();
    const res = await service.save(idaDto(), user);
    expect(res).toEqual({ status: 'CREATED', clientId: ids.client, legId: 'leg1', kmDriven: null });
    expect(prisma.routeLeg.create.mock.calls[0][0].data).toMatchObject({ tenantId: 't1', driverId: 'e1', vehicleId: ids.vehicle, destinationName: 'Pátio Sul', originName: null, startKm: 1000, endKm: null });
    expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({ where: raiseMileageWhere(ids.vehicle, 1000), data: { mileage: 1000 } });
  });

  it('grava a frente de trabalho escolhida, que precisa ser do contrato do veículo (e pode estar desativada)', async () => {
    const { service, prisma } = build();
    await service.save(idaDto({ workFrontId: ids.front }), user);
    expect(prisma.workFront.findFirst.mock.calls[0][0].where).toEqual({ id: ids.front, unitId: 'u1' }); // sem filtro de ativa
    expect(prisma.routeLeg.create.mock.calls[0][0].data).toMatchObject({ workFrontId: ids.front });
  });

  it('frente de outro contrato ou inexistente: recusa sem gravar; sem frente, grava sem ela (app antigo)', async () => {
    const wrong = build({ front: null });
    await expect(wrong.service.save(idaDto({ workFrontId: ids.front }), user)).rejects.toThrow('Frente de trabalho inválida para este veículo');
    expect(wrong.prisma.routeLeg.create).not.toHaveBeenCalled();
    const none = build();
    await none.service.save(idaDto(), user);
    expect(none.prisma.workFront.findFirst).not.toHaveBeenCalled();
    expect(none.prisma.routeLeg.create.mock.calls[0][0].data.workFrontId).toBeNull();
  });

  it('trecho já fechado no primeiro envio (feito sem internet): grava e devolve os km rodados', async () => {
    const { service, prisma } = build();
    const res = await service.save(idaDto({ endKm: 1042, endedAt }), user);
    expect(res).toMatchObject({ status: 'CREATED', kmDriven: 42 });
    expect(prisma.vehicle.updateMany.mock.calls[0][0].data).toEqual({ mileage: 1042 });
  });

  it('recusa dado errado antes de tocar no banco', async () => {
    const { service, prisma } = build();
    await expect(service.save(idaDto({ destinationName: ' ' }), user)).rejects.toThrow('Informe o nome do destino.');
    await expect(service.save(idaDto({ endKm: 999, endedAt }), user)).rejects.toThrow('O km de chegada não pode ser menor que o km inicial.');
    expect(prisma.routeLeg.create).not.toHaveBeenCalled();
  });

  it('segundo envio do trecho aberto, agora com a chegada, fecha o trecho', async () => {
    const { service, prisma } = build({ existing: { id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: null, destinationName: 'Pátio Sul' } });
    const res = await service.save(idaDto({ endKm: 1042, endedAt }), user);
    expect(res).toEqual({ status: 'UPDATED', clientId: ids.client, legId: 'leg1', kmDriven: 42 });
    expect(prisma.routeLeg.update).toHaveBeenCalledWith({ where: { id: 'leg1' }, data: { endKm: 1042, endedAt: new Date(endedAt) } });
    expect(prisma.vehicle.updateMany.mock.calls[0][0].data).toEqual({ mileage: 1042 });
  });

  it('o local de chegada (fim da volta) é gravado junto com a chegada quando o trecho ainda não tinha destino', async () => {
    const { service, prisma } = build({ existing: { id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: null, destinationName: null } });
    await service.save(idaDto({ kind: 'VOLTA', originName: 'Pátio Sul', destinationName: '  Garagem ', endKm: 1042, endedAt }), user);
    expect(prisma.routeLeg.update).toHaveBeenCalledWith({ where: { id: 'leg1' }, data: { endKm: 1042, endedAt: new Date(endedAt), destinationName: 'Garagem' } });
  });

  it('chegada menor que o km inicial gravado é recusada, mesmo que o reenvio traga outro km inicial', async () => {
    const { service } = build({ existing: { id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: null } });
    await expect(service.save(idaDto({ startKm: 900, endKm: 950, endedAt }), user)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reenvio de trecho já gravado não muda nada (nem o km do veículo)', async () => {
    const closed = { id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: 1042 };
    const open = { id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: null };
    for (const existing of [closed, open]) {
      const { service, prisma } = build({ existing });
      const res = await service.save(idaDto(existing.endKm ? { endKm: 1042, endedAt } : {}), user);
      expect(res.status).toBe('DUPLICATE');
      expect(prisma.routeLeg.update).not.toHaveBeenCalled();
      expect(prisma.routeLeg.create).not.toHaveBeenCalled();
      expect(prisma.vehicle.updateMany).not.toHaveBeenCalled();
    }
  });

  it('trecho de outro motorista: 403', async () => {
    const { service } = build({ existing: { id: 'leg1', driverId: 'outro', vehicleId: ids.vehicle, startKm: 1000, endKm: null } });
    await expect(service.save(idaDto(), user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('veículo inexistente ou inativo: 404; usuário sem funcionário: 400; funcionário inativo: 403', async () => {
    await expect(build({ vehicle: null }).service.save(idaDto(), user)).rejects.toBeInstanceOf(NotFoundException);
    await expect(build({ account: { employeeId: null } }).service.save(idaDto(), user)).rejects.toThrow('não está vinculado a um funcionário');
    await expect(build({ employee: null }).service.save(idaDto(), user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('corrida no índice único (P2002) vira duplicado', async () => {
    const { service, prisma } = build();
    prisma.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint', { code: 'P2002', clientVersion: 'test' }));
    prisma.routeLeg.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'leg9', startKm: 1000, endKm: null });
    const res = await service.save(idaDto(), user);
    expect(res).toMatchObject({ status: 'DUPLICATE', legId: 'leg9' });
  });

  it('lote: cada item tem o seu resultado; erro de dado é REJECTED e falha de servidor é RETRY', async () => {
    const { service, prisma } = build();
    prisma.$transaction.mockImplementationOnce((fn: (tx: unknown) => unknown) => fn(prisma)).mockRejectedValueOnce(new Error('banco caiu'));
    const other = '44444444-4444-4444-8444-444444444444';
    const results = await service.sync([idaDto(), idaDto({ clientId: other }), idaDto({ clientId: '55555555-5555-4555-8555-555555555555', destinationName: '' })], user);
    expect(results.map((r) => r.status)).toEqual(['CREATED', 'RETRY', 'REJECTED']);
    expect(results[2]).toMatchObject({ message: 'Informe o nome do destino.' });
  });
});

describe('Rota — o motorista corrige ou descarta o destino no app', () => {
  const mine = (over: Record<string, unknown> = {}) => ({ id: 'leg1', driverId: 'e1', vehicleId: ids.vehicle, startKm: 1000, endKm: null, endedAt: null, destinationName: 'Patio Sul', startedAt: new Date(startedAt), ...over });

  it('edição regrava o lugar, a frente e os km (o veículo e a saída não mudam) e sobe o km do veículo', async () => {
    const { service, prisma } = build({ existing: mine() });
    prisma.routeLeg.update.mockImplementationOnce(({ data }) => Promise.resolve({ id: 'leg1', ...data }));
    const res = await service.save(idaDto({ edited: true, destinationName: ' Pátio  Norte ', workFrontId: ids.front, startKm: 1010 }), user);
    expect(res).toEqual({ status: 'UPDATED', clientId: ids.client, legId: 'leg1', kmDriven: null });
    expect(prisma.routeLeg.update).toHaveBeenCalledWith({
      where: { id: 'leg1' },
      data: { vehicleId: ids.vehicle, workFrontId: ids.front, originName: null, destinationName: 'Pátio Norte', startKm: 1010, endKm: null, endedAt: null },
    });
    expect(prisma.vehicle.updateMany.mock.calls[0][0].data).toEqual({ mileage: 1010 });
    // O gestor é avisado no Painel do dia com o que mudou.
    expect(prisma.submissionIssue.create.mock.calls[0][0].data).toMatchObject({ kind: 'ROTA_EDITADA', accepted: true });
    expect(prisma.submissionIssue.create.mock.calls[0][0].data.reason).toContain('km de saída 1.000 → 1.010');
  });

  it('edição com placa errada troca o veículo (o novo precisa estar ativo) e sobe o km do novo', async () => {
    const other = '77777777-7777-4777-8777-777777777777';
    const { service, prisma } = build({ existing: mine(), vehicle: { id: other, fleet: { unitId: 'u1' } } });
    prisma.routeLeg.update.mockImplementationOnce(({ data }) => Promise.resolve({ id: 'leg1', ...data }));
    await service.save(idaDto({ edited: true, vehicleId: other }), user);
    expect(prisma.vehicle.findFirst.mock.calls[0][0].where).toEqual({ id: other, isActive: true });
    expect(prisma.routeLeg.update.mock.calls[0][0].data.vehicleId).toBe(other);
    expect(prisma.vehicle.updateMany.mock.calls[0][0].where.id).toBe(other);
    await expect(build({ existing: mine(), vehicle: null }).service.save(idaDto({ edited: true, vehicleId: other }), user)).rejects.toThrow('inativo');
  });

  it('rota esquecida: não abre outra enquanto há uma aberta desde outro dia', async () => {
    const { service, prisma } = build({ legs: [{ startedAt: new Date('2026-12-09T10:00:00Z'), kind: 'IDA', destinationName: 'Pátio Sul', originName: null }] });
    await expect(service.save(idaDto(), user)).rejects.toThrow('Você tem uma rota aberta desde');
    expect(prisma.routeLeg.create).not.toHaveBeenCalled();
    // Fechar a antiga (km de chegada) continua podendo: a regra é só para abrir uma nova.
    const ok = build();
    await ok.service.save(idaDto(), user);
    expect(ok.prisma.routeLeg.create).toHaveBeenCalled();
  });

  it('edição de destino já encerrado mantém a hora de chegada e confere o km de chegada', async () => {
    const arrived = new Date(endedAt);
    const { service, prisma } = build({ existing: mine({ endKm: 1042, endedAt: arrived }) });
    prisma.routeLeg.update.mockImplementationOnce(({ data }) => Promise.resolve({ id: 'leg1', ...data }));
    const res = await service.save(idaDto({ edited: true, endKm: 1050, endedAt: new Date().toISOString() }), user);
    expect(res).toMatchObject({ status: 'UPDATED', kmDriven: 50 });
    expect(prisma.routeLeg.update.mock.calls[0][0].data).toMatchObject({ endKm: 1050, endedAt: arrived });
    await expect(build({ existing: mine({ endKm: 1042, endedAt: arrived }) }).service.save(idaDto({ edited: true, startKm: 1100 }), user)).rejects.toThrow('km de chegada');
  });

  it('edição: destino de outro motorista é 403 e destino com mais de 48 h fica só com o gestor', async () => {
    await expect(build({ existing: mine({ driverId: 'outro' }) }).service.save(idaDto({ edited: true }), user)).rejects.toBeInstanceOf(ForbiddenException);
    const old = mine({ startedAt: new Date(Date.now() - 49 * 3600_000) });
    await expect(build({ existing: old }).service.save(idaDto({ edited: true }), user)).rejects.toThrow('só podem ser alterados pelo gestor');
  });

  it('edição de destino que o servidor ainda não tinha: grava normalmente', async () => {
    const { service, prisma } = build();
    const res = await service.save(idaDto({ edited: true }), user);
    expect(res.status).toBe('CREATED');
    expect(prisma.routeLeg.create).toHaveBeenCalled();
  });

  it('descarte apaga o destino do motorista; reenvio ou destino que nunca chegou não dá erro', async () => {
    const { service, prisma } = build({ existing: mine() });
    expect(await service.save(idaDto({ discarded: true, destinationName: '' }), user)).toMatchObject({ status: 'DELETED', legId: 'leg1' });
    expect(prisma.routeLeg.delete).toHaveBeenCalledWith({ where: { id: 'leg1' } });
    const none = build();
    expect(await none.service.save(idaDto({ discarded: true }), user)).toMatchObject({ status: 'DELETED' });
    expect(none.prisma.routeLeg.delete).not.toHaveBeenCalled();
  });

  it('descarte: destino de outro motorista é 403 e destino concluído com mais de 48 h fica só com o gestor', async () => {
    await expect(build({ existing: mine({ driverId: 'outro' }) }).service.save(idaDto({ discarded: true }), user)).rejects.toBeInstanceOf(ForbiddenException);
    const done = build({ existing: mine({ startedAt: new Date(Date.now() - 49 * 3600_000), endKm: 1042, endedAt: new Date(Date.now() - 48 * 3600_000) }) });
    await expect(done.service.save(idaDto({ discarded: true }), user)).rejects.toBeInstanceOf(BadRequestException);
    expect(done.prisma.routeLeg.delete).not.toHaveBeenCalled();
  });

  it('descarte: rota esquecida aberta há dias sai pelo motorista (senão ele não abre outra)', async () => {
    const old = build({ existing: mine({ startedAt: new Date(Date.now() - 16 * 24 * 3600_000) }) });
    expect(await old.service.save(idaDto({ discarded: true }), user)).toMatchObject({ status: 'DELETED' });
    expect(old.prisma.routeLeg.delete).toHaveBeenCalled();
    await expect(build({ existing: mine({ driverId: 'outro', startedAt: new Date(Date.now() - 16 * 24 * 3600_000) }) }).service.save(idaDto({ discarded: true }), user)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('Rota — relatório de km rodados', () => {
  const d1 = { id: 'e1', name: 'Carlos Souza', matricula: 'M-1', jobTitle: 'Motorista', departmentName: 'Operações', admissionDate: new Date('2025-01-10'), supervisor: { name: 'Ana Lima' } };
  const d2 = { id: 'e2', name: 'Bruno Lima', matricula: 'M-2', jobTitle: 'Motorista', departmentName: null, admissionDate: null, supervisor: null };
  const v1 = { id: 'v1', plate: 'ABC1D23', prefix: 'P-1' };
  const v2 = { id: 'v2', plate: 'EFG4H56', prefix: null };
  const leg = (over: Record<string, unknown>) => ({ endedAt: null, endKm: null, originName: null, destinationName: null, createdAt: new Date(), ...over });
  const legs = [
    leg({ id: 'l1', tripId: 'T1', kind: 'IDA', destinationName: 'Pátio Sul', driverId: 'e1', vehicleId: 'v1', driver: d1, vehicle: { ...v1, fleet: { unit: { name: 'Contrato Norte' } } }, workFront: { id: 'w1', name: 'Coleta Norte' }, startKm: 1000, endKm: 1042, startedAt: new Date('2026-11-26T11:00:00Z'), endedAt: new Date('2026-11-26T12:00:00Z') }),
    leg({ id: 'l2', tripId: 'T1', kind: 'VOLTA', originName: 'Pátio Sul', driverId: 'e1', vehicleId: 'v1', driver: d1, vehicle: v1, startKm: 1042, endKm: 1090, startedAt: new Date('2026-11-26T20:00:00Z'), endedAt: new Date('2026-11-26T21:00:00Z') }),
    leg({ id: 'l3', tripId: 'T2', kind: 'IDA', destinationName: 'Porto', driverId: 'e2', vehicleId: 'v2', driver: d2, vehicle: v2, startKm: 500, startedAt: new Date('2026-11-27T13:00:00Z') }),
  ];

  it('uma linha por trecho com o motorista completo, a rota, os km, o total da viagem e o checklist do dia', async () => {
    const { service, prisma } = build({ legs, checklists: [{ driverId: 'e1', vehicleId: 'v1', completedAt: new Date('2026-11-26T10:00:00Z') }] });
    const res = await service.report({ from: '2026-11-01', to: '2026-11-30' });
    expect(res.rows.map((r) => [r.id, r.routeLabel, r.kmDriven, r.tripKm, r.checklist.done])).toEqual([
      ['l1', 'Para Pátio Sul', 42, 90, true],
      ['l2', 'De Pátio Sul', 48, 90, true],
      ['l3', 'Para Porto', null, null, false],
    ]);
    expect(res.rows[0].driver).toEqual({ id: 'e1', name: 'Carlos Souza', matricula: 'M-1', jobTitle: 'Motorista', departmentName: 'Operações', supervisorName: 'Ana Lima', admissionDate: d1.admissionDate });
    expect(res.rows[0].day).toBe('2026-11-26');
    expect(res.rows[0].checklist.at).toEqual(new Date('2026-11-26T10:00:00Z'));
    // Contrato do veículo e a frente escolhida; rota antiga (sem frente) vem vazia.
    expect(res.rows[0]).toMatchObject({ contract: 'Contrato Norte', workFront: { id: 'w1', name: 'Coleta Norte' }, vehicle: { id: 'v1', plate: 'ABC1D23', prefix: 'P-1' } });
    expect(res.rows[2]).toMatchObject({ contract: null, workFront: null });
    expect(res.rows[2].status).toBe('OPEN');
    expect(res.summary).toEqual({ legs: 3, openLegs: 1, kmDriven: 90, trips: 2, drivers: 2, daysWithoutChecklist: 1 });
    expect(res.byDriver.map((d) => [d.name, d.kmDriven, d.trips, d.daysWithRoute, d.daysWithoutChecklist])).toEqual([['Carlos Souza', 90, 1, 1, 0], ['Bruno Lima', 0, 1, 1, 1]]);
    expect(res.truncated).toBe(false);
    // O checklist só vale para o mesmo motorista no mesmo veículo.
    expect(prisma.checklist.findMany.mock.calls[0][0].where).toMatchObject({ driverId: { in: ['e1', 'e2'] }, vehicleId: { in: ['v1', 'v2'] } });
  });

  it('checklist de outro dia, de outro motorista ou de outro veículo não conta', async () => {
    const { service } = build({
      legs: [legs[0]],
      checklists: [
        { driverId: 'e1', vehicleId: 'v1', completedAt: new Date('2026-11-25T10:00:00Z') }, // dia anterior
        { driverId: 'e2', vehicleId: 'v1', completedAt: new Date('2026-11-26T10:00:00Z') }, // outro motorista
        { driverId: 'e1', vehicleId: 'v2', completedAt: new Date('2026-11-26T10:00:00Z') }, // outro veículo
      ],
    });
    const res = await service.report({ from: '2026-11-01', to: '2026-11-30' });
    expect(res.rows[0].checklist).toEqual({ done: false, at: null });
  });

  it('o dia segue o fuso da empresa: 23h em São Paulo (02h UTC do dia seguinte) é o mesmo dia do checklist da manhã', async () => {
    const late = leg({ ...legs[0], startedAt: new Date('2026-11-27T02:30:00Z'), endedAt: null, endKm: null });
    const { service } = build({ legs: [late], checklists: [{ driverId: 'e1', vehicleId: 'v1', completedAt: new Date('2026-11-26T12:00:00Z') }] });
    const res = await service.report({ from: '2026-11-01', to: '2026-11-30' });
    expect(res.rows[0].day).toBe('2026-11-26');
    expect(res.rows[0].checklist.done).toBe(true);
  });

  it('filtros viram a consulta: motorista, veículo, situação e parte do nome do lugar', async () => {
    const { service, prisma } = build();
    await service.report({ from: '2026-11-01', to: '2026-11-30', driverId: 'e1', vehicleId: 'v1', status: 'OPEN', place: '  pátio  sul ' });
    const where = prisma.routeLeg.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ driverId: 'e1', vehicleId: 'v1', endedAt: null });
    expect(where.OR).toEqual([{ originName: { contains: 'pátio sul', mode: 'insensitive' } }, { destinationName: { contains: 'pátio sul', mode: 'insensitive' } }]);
    expect(where.startedAt.gte).toBeInstanceOf(Date);
    expect(where.startedAt.lt).toBeInstanceOf(Date);
  });

  it('sem trechos no período: resposta vazia, sem consultar checklists', async () => {
    const { service, prisma } = build();
    const res = await service.report({ from: '2026-11-01', to: '2026-11-30' });
    expect(res.rows).toEqual([]);
    expect(res.summary).toEqual({ legs: 0, openLegs: 0, kmDriven: 0, trips: 0, drivers: 0, daysWithoutChecklist: 0 });
    expect(prisma.checklist.findMany).not.toHaveBeenCalled();
  });

  it('corta em 5.000 linhas e avisa', async () => {
    const many = Array.from({ length: 5001 }, (_, i) => leg({ ...legs[2], id: `x${i}`, tripId: `T${i}` }));
    const { service } = build({ legs: many });
    const res = await service.report({ from: '2026-11-01', to: '2026-11-30' });
    expect(res.truncated).toBe(true);
    expect(res.rows).toHaveLength(5000);
  });
});

describe('Rota — "meu dia" (outro celular retoma a rota)', () => {
  const ida = {
    clientId: 'c-ida', tripId: 't1', vehicleId: 'v1', kind: 'IDA', originName: 'Garagem', destinationName: 'Fazenda Canoas',
    startKm: 1000, endKm: 1020, startedAt: new Date('2026-12-02T08:00:00Z'), endedAt: new Date('2026-12-02T08:50:00Z'),
    vehicle: { plate: 'SMF8E45', prefix: 'SM45' }, workFront: { id: 'f1', name: 'Preparo de Solo' },
  };

  it('devolve a viagem inteira (a ida encerrada esperando a volta) e as inspeções de hoje do motorista', async () => {
    const { service, prisma } = build({
      checklists: [{ id: 'k1', clientId: 'ck1', completedAt: new Date('2026-12-02T07:30:00Z'), vehicle: { plate: 'SMF8E45', prefix: null, status: 'LIBERADO' }, template: { name: 'Diário' }, _count: { answers: 2 } }],
    });
    prisma.routeLeg.findMany.mockResolvedValueOnce([{ tripId: 't1' }]).mockResolvedValueOnce([ida]);
    const day = await service.myDay(user, new Date('2026-12-02T12:00:00Z'));
    expect(day.legs).toEqual([{
      clientId: 'c-ida', tripId: 't1', vehicleId: 'v1', vehicleLabel: 'SMF8E45 · SM45', workFrontId: 'f1', workFrontName: 'Preparo de Solo',
      kind: 'IDA', originName: 'Garagem', destinationName: 'Fazenda Canoas', startKm: 1000, startedAt: '2026-12-02T08:00:00.000Z', endKm: 1020, endedAt: '2026-12-02T08:50:00.000Z',
    }]);
    expect(day.inspections).toEqual([{ clientId: 'ck1', vehicleLabel: 'SMF8E45', templateName: 'Diário', completedAt: '2026-12-02T07:30:00.000Z', vehicleStatus: 'LIBERADO', ncsOpened: 2 }]);
    // Só do próprio motorista.
    expect(prisma.routeLeg.findMany.mock.calls[0][0].where.driverId).toBe('e1');
    expect(prisma.routeLeg.findMany.mock.calls[1][0].where).toEqual({ driverId: 'e1', tripId: { in: ['t1'] } });
    expect(prisma.checklist.findMany.mock.calls[0][0].where.driverId).toBe('e1');
  });

  it('sem rota recente: não busca viagens; usuário sem colaborador vinculado recebe 400', async () => {
    const { service, prisma } = build();
    expect((await service.myDay(user)).legs).toEqual([]);
    expect(prisma.routeLeg.findMany).toHaveBeenCalledTimes(1);
    await expect(build({ account: { employeeId: null } }).service.myDay(user)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Rota — o gestor corrige no portal', () => {
  const leg = { id: 'leg1', vehicleId: ids.vehicle, workFrontId: null, originName: 'Garagem', destinationName: 'Pátio Sul', startKm: 1000, endKm: null, startedAt: new Date('2026-12-09T10:00:00Z'), endedAt: null };
  const base = { startKm: 1000, startedAt: '2026-12-09T10:00:00Z', note: 'Rota esquecida aberta' };

  it('encerra a rota esquecida com o km e a hora de chegada e registra quem corrigiu e por quê', async () => {
    const { service, prisma } = build({ existing: leg });
    prisma.routeLeg.update.mockImplementationOnce(({ data }) => Promise.resolve({ id: 'leg1', ...data }));
    const res = await service.managerEdit('leg1', { ...base, endKm: 1040, endedAt: '2026-12-09T12:00:00Z' }, 'u1');
    expect(res.kmDriven).toBe(40);
    expect(prisma.routeLeg.update.mock.calls[0][0].data).toMatchObject({ endKm: 1040, editNote: 'Rota esquecida aberta', destinationName: 'Pátio Sul' });
  });

  it('confere chegada e km, motivo obrigatório e veículo novo ativo', async () => {
    const s = () => build({ existing: leg }).service;
    await expect(s().managerEdit('leg1', { ...base, endKm: 1040 }, 'u1')).rejects.toThrow('km e a hora de chegada');
    await expect(s().managerEdit('leg1', { ...base, endKm: 900, endedAt: '2026-12-09T12:00:00Z' }, 'u1')).rejects.toThrow('menor que o km de saída');
    await expect(s().managerEdit('leg1', { ...base, endKm: 1040, endedAt: '2026-12-09T09:00:00Z' }, 'u1')).rejects.toThrow('antes da saída');
    await expect(s().managerEdit('leg1', { ...base, note: 'ok' }, 'u1')).rejects.toThrow('motivo');
    const other = '77777777-7777-4777-8777-777777777777';
    const none = build({ existing: leg, vehicle: null });
    await expect(none.service.managerEdit('leg1', { ...base, vehicleId: other }, 'u1')).rejects.toThrow('inativo');
    expect(none.prisma.vehicle.findFirst.mock.calls[0][0].where).toEqual({ id: other, isActive: true });
  });
});
