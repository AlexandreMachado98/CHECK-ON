import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { DrivingService } from './driving.service';
import { TAG_GROUPS, contradiction, isAlert, shortName } from './driving-rules';

const TOKEN = 'a'.repeat(32);
const vehicle = { id: 'v1', tenantId: 't1', plate: 'ABC1D23', prefix: 'P-1', model: 'Ônibus', status: 'LIBERADO', emExpiresAt: null as Date | null, emReleasedUntil: null as Date | null, fleet: { unitId: 'u1' }, tenant: { name: 'Transportes Sul' } };
const at = (h: number) => new Date(Date.UTC(2026, 10, 26, h));
const chk = (id: string, vehicleId: string, driverId: string, name: string, h: number, plate = 'ABC1D23') => ({
  id, vehicleId, driverId, completedAt: at(h), driver: { name }, vehicle: { plate, prefix: null, model: null },
});

function service({ checklists = [] as unknown[], recent = null as unknown, found = vehicle as unknown, leg = null as unknown, employee = null as unknown } = {}) {
  const prisma = {
    vehicle: { findFirst: vi.fn().mockResolvedValue(found) },
    checklist: { findMany: vi.fn().mockResolvedValue(checklists) },
    routeLeg: { findFirst: vi.fn().mockResolvedValue(leg) },
    employee: { findFirst: vi.fn().mockResolvedValue(employee) },
    drivingFeedback: {
      findFirst: vi.fn().mockResolvedValue(recent),
      create: vi.fn().mockResolvedValue({ id: 'fb1' }),
      update: vi.fn(({ data }) => Promise.resolve({ id: 'fb1', ...data })),
    },
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestora Ana' }) },
    $queryRaw: vi.fn().mockResolvedValue([{ count: 0 }]),
    $executeRaw: vi.fn(),
  };
  return { driving: new DrivingService(prisma as never), prisma };
}

afterEach(() => vi.restoreAllMocks());

describe('QR único do veículo — motorista e rota de hoje', () => {
  it('motorista da rota em andamento (com o crachá) e a rota, sem km; o filtro é pela empresa do veículo', async () => {
    const { driving, prisma } = service({
      checklists: [chk('c1', 'v1', 'd1', 'Carlos Eduardo de Souza', 7)],
      leg: { kind: 'IDA', originName: 'Garagem', destinationName: 'Obra Norte', startedAt: at(8), endedAt: null, driverId: 'd2', workFront: { name: 'Frente Norte' } },
      employee: { name: 'Bruno Lima', avatar: '🚚', jobTitle: 'MOTORISTA', badgeToken: 'b'.repeat(64) },
    });
    const res = await driving.publicVehicle(TOKEN);
    expect(res.route).toEqual({ kind: 'IDA', originName: 'Garagem', destinationName: 'Obra Norte', workFront: 'Frente Norte', startedAt: at(8), endedAt: null, status: 'EM_ANDAMENTO' });
    expect(res.driver).toEqual({ name: 'Bruno L.', avatar: '🚚', jobTitle: 'Motorista', badgeToken: 'b'.repeat(64) });
    expect(prisma.employee.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'd2', tenantId: 't1', isActive: true });
    expect(prisma.routeLeg.findFirst.mock.calls[0][0].where).toMatchObject({ tenantId: 't1', vehicleId: 'v1' });
  });

  it('sem rota hoje: o motorista é quem fez o checklist; sem nada, vazio', async () => {
    const withChecklist = service({ checklists: [chk('c1', 'v1', 'd1', 'Carlos Souza', 7)], employee: { name: 'Carlos Souza', avatar: null, jobTitle: null, badgeToken: null } });
    const res = await withChecklist.driving.publicVehicle(TOKEN);
    expect(res.route).toBeNull();
    expect(withChecklist.prisma.employee.findFirst.mock.calls[0][0].where.id).toBe('d1');
    expect(res.driver).toMatchObject({ name: 'Carlos S.' });
    const empty = await service().driving.publicVehicle(TOKEN);
    expect(empty.driver).toBeNull();
    expect(empty.route).toBeNull();
  });
});

describe('Como estou dirigindo — página do passageiro', () => {
  it('só motoristas DESTE veículo: o atual é o do checklist mais recente, depois a troca de turno (sem repetir)', async () => {
    const { driving, prisma } = service({
      checklists: [
        // A consulta já traz só os checklists deste veículo (v1), das últimas horas, do mais recente ao mais antigo.
        chk('c4', 'v1', 'd2', 'Bruno Lima', 12),
        chk('c2', 'v1', 'd1', 'Carlos Eduardo de Souza', 7), // motorista da manhã, mesmo veículo
        chk('c0', 'v1', 'd1', 'Carlos Eduardo de Souza', 5), // inspeção anterior do Carlos (não repete)
      ],
    });
    const res = await driving.publicVehicle(TOKEN);
    expect(res.companyName).toBe('Transportes Sul');
    expect(res.current).toMatchObject({ checklistId: 'c4', driverName: 'Bruno L.', plate: 'ABC1D23' });
    expect(res.others.map((o) => [o.checklistId, o.driverName])).toEqual([['c2', 'Carlos S.']]);
    // Consulta restrita ao veículo da placa e à janela de horas (não ao contrato inteiro).
    const where = prisma.checklist.findMany.mock.calls[0][0].where;
    expect(where.vehicleId).toBe('v1');
    expect(where.vehicle?.fleet).toBeUndefined();
    expect(where.completedAt.gte).toBeInstanceOf(Date);
    // Quadro de segurança: checklist do veículo, sem eletromecânica registrada, liberado.
    expect(res.safety).toEqual({ checklistToday: { at: at(12), driverName: 'Bruno L.' }, electromechanical: { state: 'SEM_REGISTRO', expiresAt: null }, status: 'LIBERADO' });
  });

  it('quadro de segurança: sem checklist hoje e eletromecânica vencida (bloqueado)', async () => {
    const { driving } = service({ found: { ...vehicle, emExpiresAt: new Date('2020-01-01T00:00:00Z') } });
    const res = await driving.publicVehicle(TOKEN);
    expect(res.safety).toEqual({ checklistToday: null, electromechanical: { state: 'VENCIDA', expiresAt: '2020-01-01' }, status: 'BLOQUEADO' });
  });

  it('QR inválido ou trocado: 404 sem consultar nada', async () => {
    const { driving, prisma } = service();
    await expect(driving.publicVehicle('curto')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.vehicle.findFirst).not.toHaveBeenCalled();
    const gone = service({ found: null });
    await expect(gone.driving.publicVehicle(TOKEN)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('grava a avaliação com o motorista do checklist escolhido e marca alerta para celular ao volante', async () => {
    const { driving, prisma } = service({ checklists: [chk('c4', 'v1', 'd2', 'Bruno Lima', 12)] });
    await driving.submit(TOKEN, { checklistId: 'c4', rating: 4, tags: ['CELULAR', 'CELULAR'], comment: '  usou o celular  ', deviceId: 'aparelho-123' }, '1.2.3.4');
    const data = prisma.drivingFeedback.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ tenantId: 't1', vehicleId: 'v1', checklistId: 'c4', driverId: 'd2', rating: 4, tags: ['CELULAR'], comment: 'usou o celular', alert: true });
    expect(data.deviceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.deviceHash).not.toContain('aparelho');
  });

  it('recusa motorista fora da lista de hoje e repetição do mesmo aparelho', async () => {
    const { driving } = service({ checklists: [chk('c4', 'v1', 'd2', 'Bruno Lima', 12)] });
    await expect(driving.submit(TOKEN, { checklistId: '00000000-0000-0000-0000-000000000000', rating: 5 }, '1.2.3.4')).rejects.toBeInstanceOf(BadRequestException);
    const again = service({ checklists: [chk('c4', 'v1', 'd2', 'Bruno Lima', 12)], recent: { id: 'old' } });
    await expect(again.driving.submit(TOKEN, { checklistId: 'c4', rating: 5, deviceId: 'aparelho-123' }, '1.2.3.4')).rejects.toBeInstanceOf(HttpException);
    expect(again.prisma.drivingFeedback.create).not.toHaveBeenCalled();
  });

  it('sem motorista identificado: avaliação só do veículo', async () => {
    const { driving, prisma } = service();
    await driving.submit(TOKEN, { rating: 2 }, undefined);
    expect(prisma.drivingFeedback.create.mock.calls[0][0].data).toMatchObject({ driverId: null, checklistId: null, alert: true, deviceHash: null });
  });
});

describe('Como estou dirigindo — pontos positivos e de atenção', () => {
  it('a página recebe os dois grupos; elogios não viram alerta', async () => {
    const { driving, prisma } = service({ checklists: [chk('c4', 'v1', 'd2', 'Bruno Lima', 12)] });
    const page = await driving.publicVehicle(TOKEN);
    expect(page.tagGroups.positive).toContain('DIRECAO_SEGURA');
    expect(page.tagGroups.attention).toContain('CELULAR');
    expect(page.tags.EDUCADO).toBe('Motorista educado');
    await driving.submit(TOKEN, { checklistId: 'c4', rating: 5, tags: ['DIRECAO_SEGURA', 'EDUCADO', 'PONTUAL'] }, '1.2.3.4');
    expect(prisma.drivingFeedback.create.mock.calls[0][0].data).toMatchObject({ alert: false, tags: ['DIRECAO_SEGURA', 'EDUCADO', 'PONTUAL'] });
  });

  it('recusa pontos que se contradizem (ex.: pontual e atraso)', async () => {
    const { driving, prisma } = service({ checklists: [chk('c4', 'v1', 'd2', 'Bruno Lima', 12)] });
    await expect(driving.submit(TOKEN, { checklistId: 'c4', rating: 3, tags: ['PONTUAL', 'PONTUALIDADE'] }, '1.2.3.4')).rejects.toThrow('Marque só um entre "Pontual" e "Atraso"');
    expect(prisma.drivingFeedback.create).not.toHaveBeenCalled();
    expect(contradiction(['DIRECAO_SEGURA', 'CELULAR'])).toEqual(['Direção segura', 'Celular ao volante']);
    expect(contradiction(['EDUCADO', 'VELOCIDADE'])).toBeNull();
    expect(TAG_GROUPS.positive.some((t) => TAG_GROUPS.attention.includes(t))).toBe(false);
  });
});

describe('Como estou dirigindo — tratativa do gestor', () => {
  it('marcar como tratada exige descrever o que foi feito e guarda quem tratou', async () => {
    const { driving, prisma } = service();
    prisma.drivingFeedback.findFirst.mockResolvedValue({ id: 'fb1' });
    await expect(driving.treat('fb1', { status: 'TRATADA', treatment: 'ok' }, { id: 'u1' })).rejects.toBeInstanceOf(BadRequestException);
    const res = await driving.treat('fb1', { status: 'TRATADA', treatment: 'Conversa com o motorista e reciclagem de direção defensiva.' }, { id: 'u1' });
    expect(res).toMatchObject({ status: 'TRATADA', treatedByName: 'Gestora Ana' });
    expect(res.treatedAt).toBeInstanceOf(Date);
    const back = await driving.treat('fb1', { status: 'EM_ANALISE' }, { id: 'u1' });
    expect(back).toMatchObject({ status: 'EM_ANALISE', treatedAt: null, treatedByName: null });
  });
});

describe('Regras', () => {
  it('nome curto e alerta', () => {
    expect(shortName('Carlos Eduardo de Souza')).toBe('Carlos S.');
    expect(shortName('Ana')).toBe('Ana');
    expect(shortName('Motorista 136')).toBe('Motorista 136');
    expect(shortName('  maria   dos santos ')).toBe('maria S.');
    expect(isAlert(2, [])).toBe(true);
    expect(isAlert(5, ['CELULAR'])).toBe(true);
    expect(isAlert(3, ['VELOCIDADE'])).toBe(false);
  });
});

describe('Como estou dirigindo — lista do portal', () => {
  function listService() {
    const prisma = {
      drivingFeedback: {
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
        aggregate: vi.fn().mockResolvedValue({ _avg: { rating: null }, _count: { _all: 0 } }),
        count: vi.fn().mockResolvedValue(0),
      },
      employee: { findMany: vi.fn().mockResolvedValue([]) },
      user: { findMany: vi.fn().mockResolvedValue([]) },
    };
    return { driving: new DrivingService(prisma as never), prisma };
  }

  it('filtro por veículo restringe só a lista de avaliações; ranking e totais seguem o período', async () => {
    const { driving, prisma } = listService();
    await driving.list({ days: '30', vehicleId: 'v1' });
    expect(prisma.drivingFeedback.findMany.mock.calls[0][0].where.vehicleId).toBe('v1');
    expect(prisma.drivingFeedback.groupBy.mock.calls[0][0].where.vehicleId).toBeUndefined();
    expect(prisma.drivingFeedback.aggregate.mock.calls[0][0].where.vehicleId).toBeUndefined();
  });

  it('sem filtro de veículo, a lista não restringe por veículo', async () => {
    const { driving, prisma } = listService();
    await driving.list({ days: '30' });
    expect(prisma.drivingFeedback.findMany.mock.calls[0][0].where).not.toHaveProperty('vehicleId');
  });
});

describe('DrivingService.removeMany', () => {
  it('exclui várias avaliações de uma vez, sem repetir ids', async () => {
    const prisma = { drivingFeedback: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) } };
    const { DrivingService: Service } = await import('./driving.service');
    const r = await new Service(prisma as never).removeMany(['a', 'b', 'a']);
    expect(r).toEqual({ removed: 2 });
    expect(prisma.drivingFeedback.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b'] } } });
  });
});

describe('média de estrelas dos motoristas', () => {
  it('só gestor e administrador veem a média', async () => {
    const { canSeeAverages } = await import('./driving.controller');
    expect(canSeeAverages('GESTOR')).toBe(true);
    expect(canSeeAverages('ADMIN_EMPRESA')).toBe(true);
    expect(canSeeAverages('SUPERVISOR')).toBe(false);
    expect(canSeeAverages('TST')).toBe(false);
    expect(canSeeAverages(undefined)).toBe(false);
  });

  it('média de cada motorista com todas as avaliações', async () => {
    const prisma = { drivingFeedback: { groupBy: vi.fn().mockResolvedValue([{ driverId: 'a', _avg: { rating: 4.333 }, _count: { _all: 3 } }]) } };
    const { DrivingService: Service } = await import('./driving.service');
    expect(await new Service(prisma as never).driversAverage()).toEqual([{ driverId: 'a', average: 4.3, count: 3 }]);
  });
});
