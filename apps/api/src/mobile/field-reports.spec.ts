import { raiseMileageWhere } from '../common/mileage';
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FieldReportsService, checkDeviceDate, fuelConsumption, type DamageReportDto, type FuelRecordDto, type FuelRow } from './field-reports';
import { ncForApp } from './mobile.service';
import { withReport } from '../nc/nc.service';

const user = { id: 'u1', role: 'MOTORISTA' };
const ids = { client: '11111111-1111-4111-8111-111111111111', vehicle: '33333333-3333-4333-8333-333333333333' };
const now = new Date().toISOString();

function build(opts: { existingNc?: unknown; existingFuel?: unknown; vehicle?: unknown; activeNcs?: { severity: string }[]; autoBlock?: boolean; photoOk?: boolean } = {}) {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue({ employeeId: 'e1' }) },
    employee: { findFirst: vi.fn().mockResolvedValue({ id: 'e1', name: 'João Silva' }) },
    vehicle: {
      findFirst: vi.fn().mockResolvedValue('vehicle' in opts ? opts.vehicle : { id: ids.vehicle, status: 'LIBERADO' }),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    nonConformity: {
      findFirst: vi.fn().mockResolvedValue(opts.existingNc ?? null),
      create: vi.fn(({ data }) => Promise.resolve({ id: 'nc1', ...data })),
      findMany: vi.fn().mockResolvedValue(opts.activeNcs ?? [{ severity: 'CRITICAL' }]),
    },
    fuelRecord: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(opts.existingFuel ?? null),
      create: vi.fn(({ data }) => Promise.resolve({ id: 'f1', ...data })),
    },
    checklist: { findMany: vi.fn().mockResolvedValue([{ vehicleId: 'v1' }]) },
    routeLeg: { findMany: vi.fn().mockResolvedValue([{ vehicleId: 'v1' }, { vehicleId: 'v2' }]) },
    tenant: { findUnique: vi.fn().mockResolvedValue({ autoBlockCriticalNc: opts.autoBlock ?? true }) },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  const storage = { isChecklistPhotoUrl: vi.fn().mockReturnValue(opts.photoOk ?? true) };
  const cls = { get: vi.fn().mockReturnValue('t1') };
  return { service: new FieldReportsService(prisma as never, storage as never, cls as never), prisma };
}

const damage = (over: Partial<DamageReportDto> = {}): DamageReportDto => ({
  clientId: ids.client, vehicleId: ids.vehicle, category: 'PNEU', description: '  Pneu  traseiro furado ', canRun: false, photoUrls: ['https://x/a.jpg'], reportedAt: now, ...over,
});
const fuel = (over: Partial<FuelRecordDto> = {}): FuelRecordDto => ({
  clientId: ids.client, vehicleId: ids.vehicle, odometerKm: 12_500, liters: 45.456, totalCost: 280.4, fuelType: 'DIESEL_S10', filledAt: now, ...over,
});

describe('Relato de avaria pelo app', () => {
  it('abre NC crítica do relato (sem inspeção), com o motorista, as fotos e o texto limpo, e bloqueia o veículo', async () => {
    const { service, prisma } = build();
    const res = await service.reportDamage(damage(), user);
    expect(res).toEqual({ status: 'CREATED', clientId: ids.client, ncId: 'nc1' });
    expect(prisma.nonConformity.create.mock.calls[0][0].data).toMatchObject({
      source: 'RELATO', severity: 'CRITICAL', status: 'OPEN', reportCategory: 'PNEU', reportText: 'Pneu traseiro furado',
      reportPhotoUrls: ['https://x/a.jpg'], reportedById: 'e1', reportedByName: 'João Silva', vehicleId: ids.vehicle, clientId: ids.client,
    });
    expect(prisma.vehicle.update).toHaveBeenCalledWith({ where: { id: ids.vehicle }, data: { status: 'BLOQUEADO' } });
  });

  it('veículo que pode rodar: NC média, veículo em atenção; empresa sem bloqueio automático: crítica só põe em atenção', async () => {
    const medium = build({ activeNcs: [{ severity: 'MEDIUM' }] });
    await medium.service.reportDamage(damage({ canRun: true }), user);
    expect(medium.prisma.nonConformity.create.mock.calls[0][0].data.severity).toBe('MEDIUM');
    expect(medium.prisma.vehicle.update).toHaveBeenCalledWith({ where: { id: ids.vehicle }, data: { status: 'ATENCAO' } });
    const noBlock = build({ autoBlock: false });
    await noBlock.service.reportDamage(damage(), user);
    expect(noBlock.prisma.vehicle.update).toHaveBeenCalledWith({ where: { id: ids.vehicle }, data: { status: 'ATENCAO' } });
  });

  it('reenvio do mesmo relato não abre outra NC', async () => {
    const { service, prisma } = build({ existingNc: { id: 'nc9' } });
    expect(await service.reportDamage(damage(), user)).toEqual({ status: 'DUPLICATE', clientId: ids.client, ncId: 'nc9' });
    expect(prisma.nonConformity.create).not.toHaveBeenCalled();
  });

  it('recusa foto de fora da plataforma, veículo inativo e data no futuro', async () => {
    await expect(build({ photoOk: false }).service.reportDamage(damage(), user)).rejects.toBeInstanceOf(BadRequestException);
    await expect(build({ vehicle: null }).service.reportDamage(damage(), user)).rejects.toBeInstanceOf(NotFoundException);
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(build().service.reportDamage(damage({ reportedAt: future }), user)).rejects.toThrow('futuro');
    expect(() => checkDeviceDate(new Date(Date.now() + 5 * 60 * 1000).toISOString())).not.toThrow();
  });

  it('no portal o relato aparece como "Avaria relatada: <tipo>", com as fotos no formato { photoUrl }', () => {
    const nc = withReport({ source: 'RELATO', severity: 'CRITICAL', reportCategory: 'PNEU', reportText: 'Furou', reportPhotoUrls: ['u1'], reportedByName: 'João', item: null });
    expect(nc.item).toMatchObject({ text: 'Avaria relatada: Pneu', isCritical: true });
    expect(nc.report).toEqual({ category: 'Pneu', text: 'Furou', driverName: 'João', photos: [{ photoUrl: 'u1' }] });
    expect(withReport({ source: 'CHECKLIST', severity: 'LOW', item: { text: 'Farol' } }).report).toBeNull();
  });

  it('para o app (inclusive versões antigas) a NC do relato tem itemId e item preenchidos', () => {
    const base = { id: 'nc1', vehicleId: 'v', status: 'OPEN', severity: 'MEDIUM', notes: null, occurrences: 1, lastOccurrenceAt: null, createdAt: new Date() };
    const relato = ncForApp({ ...base, itemId: null, item: null, source: 'RELATO', reportCategory: 'FREIO', reportText: 'Pedal baixo' });
    expect(relato).toMatchObject({ itemId: 'relato-nc1', item: { text: 'Avaria relatada: Freio', isCritical: false }, notes: 'Pedal baixo' });
    expect(relato).not.toHaveProperty('source');
    const normal = ncForApp({ ...base, itemId: 'i1', item: { text: 'Farol', isCritical: false }, source: 'CHECKLIST', reportCategory: null, reportText: null });
    expect(normal).toMatchObject({ itemId: 'i1', item: { text: 'Farol' } });
  });
});

describe('Abastecimento pelo app', () => {
  it('grava com os valores arredondados e sobe o km do veículo', async () => {
    const { service, prisma } = build();
    expect(await service.saveFuel(fuel({ station: '  Posto   Central ' }), user)).toEqual({ status: 'CREATED', clientId: ids.client, id: 'f1' });
    expect(prisma.fuelRecord.create.mock.calls[0][0].data).toMatchObject({ liters: 45.46, totalCost: 280.4, station: 'Posto Central', fullTank: true, driverId: 'e1' });
    expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({ where: raiseMileageWhere(ids.vehicle, 12_500), data: { mileage: 12_500 } });
  });

  it('reenvio não duplica; foto de fora da plataforma é recusada', async () => {
    const dup = build({ existingFuel: { id: 'f9' } });
    expect(await dup.service.saveFuel(fuel(), user)).toMatchObject({ status: 'DUPLICATE', id: 'f9' });
    expect(dup.prisma.fuelRecord.create).not.toHaveBeenCalled();
    await expect(build({ photoOk: false }).service.saveFuel(fuel({ photoUrl: 'https://outro/a.jpg' }), user)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('consumo: km desde o tanque cheio anterior dividido pelos litros colocados desde então', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 11, day));
    const rows: FuelRow[] = [
      { id: 'a', vehicleId: 'v1', odometerKm: 10_000, liters: 50, totalCost: null, fullTank: true, filledAt: at(1) },
      { id: 'b', vehicleId: 'v1', odometerKm: 10_200, liters: 20, totalCost: null, fullTank: false, filledAt: at(2) },
      { id: 'c', vehicleId: 'v1', odometerKm: 10_600, liters: 40, totalCost: null, fullTank: true, filledAt: at(3) },
      { id: 'd', vehicleId: 'v2', odometerKm: 500, liters: 30, totalCost: null, fullTank: true, filledAt: at(1) },
      { id: 'e', vehicleId: 'v2', odometerKm: 480, liters: 30, totalCost: null, fullTank: true, filledAt: at(2) }, // km errado
    ];
    const result = fuelConsumption(rows);
    expect(result.get('a')).toBeNull(); // primeiro tanque cheio: sem referência
    expect(result.get('b')).toBeNull(); // parcial
    expect(result.get('c')).toEqual({ kmDriven: 600, kmPerLiter: 10 }); // 600 km / (20 + 40) l
    expect(result.get('e')).toBeNull();
  });
});

describe('consumo fora do plausível', () => {
  it('km digitado com um zero a mais não vira consumo (fica vazio)', () => {
    const at = (d: string) => new Date(`2026-12-${d}T10:00:00Z`);
    const rows: FuelRow[] = [
      { id: 'a', vehicleId: 'v', odometerKm: 10000, liters: 50, fullTank: true, filledAt: at('01') },
      { id: 'b', vehicleId: 'v', odometerKm: 105000, liters: 50, fullTank: true, filledAt: at('02') },
      { id: 'c', vehicleId: 'v', odometerKm: 105400, liters: 40, fullTank: true, filledAt: at('03') },
    ];
    const result = fuelConsumption(rows);
    expect(result.get('b')).toBeNull(); // 95.000 km em 50 l
    expect(result.get('c')).toEqual({ kmDriven: 400, kmPerLiter: 10 });
  });
});

describe('Avisos para o celular', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const since = '2026-12-04T11:00:00Z';
  const base = { severity: 'MEDIUM', source: 'CHECKLIST', reportCategory: null, reportedById: null, vehicle: { plate: 'ABC1D23', prefix: 'P-1' }, item: { text: 'Farol' } };

  it('sem "desde": só a hora do servidor, sem avisos do passado', async () => {
    const { service, prisma } = build();
    expect(await service.alerts(user, undefined, now)).toEqual({ serverTime: now.toISOString(), items: [] });
    expect(prisma.nonConformity.findMany).not.toHaveBeenCalled();
  });

  it('avisa NC aberta por outra pessoa e NC resolvida nos veículos que o motorista usou; não avisa a que ele mesmo abriu', async () => {
    const { service, prisma } = build({
      activeNcs: [
        { ...base, id: 'n1', status: 'OPEN', createdAt: new Date('2026-12-04T11:30:00Z'), resolvedAt: null, answer: { itemText: 'Farol queimado', checklist: { driverId: 'outro' } } },
        { ...base, id: 'n2', status: 'OPEN', createdAt: new Date('2026-12-04T11:40:00Z'), resolvedAt: null, answer: { itemText: 'Pneu', checklist: { driverId: 'e1' } } },
        { ...base, id: 'n3', status: 'RESOLVED', createdAt: new Date('2026-12-01T10:00:00Z'), resolvedAt: new Date('2026-12-04T11:50:00Z'), source: 'RELATO', reportCategory: 'FREIO', reportedById: 'e1', item: null, answer: null },
      ] as never,
    });
    const res = await service.alerts(user, since, now);
    expect(res.items.map((i) => `${i.ncId}:${i.kind}`)).toEqual(['n1:OPENED', 'n3:RESOLVED']);
    expect(res.items[0]).toMatchObject({ vehicleLabel: 'ABC1D23 · P-1', text: 'Farol queimado' });
    expect(res.items[1].text).toBe('Avaria relatada: Freio');
    expect(prisma.nonConformity.findMany.mock.calls[0][0].where.vehicleId).toEqual({ in: ['v1', 'v2'] });
  });
});
