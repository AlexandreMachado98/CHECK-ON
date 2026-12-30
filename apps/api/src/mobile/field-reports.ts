import { raiseMileageWhere } from '../common/mileage';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpStatus,
  Injectable,
  NotFoundException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import type { Request, Response } from 'express';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { autoBlockCriticalNc } from '../company/company-settings';
import { ACTIVE_NC_STATUSES, escalateVehicleStatus, vehicleStatusFromActiveNcs } from '../checklist/checklist-rules';
import { ReportQueryDto, resolveReportRange } from '../dashboard/report-period';
import { dashboardTimeZone } from '../dashboard/time-zone';

/** Perfis que registram em campo (app). */
const DRIVER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA'];
const TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;
const MAX_KM = 9_999_999;
/** Tolerância para o relógio do celular adiantado. */
const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;

/** Tipos de avaria que o motorista escolhe no app (o portal mostra o nome). */
export const DAMAGE_CATEGORIES = {
  PNEU: 'Pneu',
  FREIO: 'Freio',
  ELETRICA: 'Luz no painel / parte elétrica',
  MECANICA: 'Motor / mecânica',
  LATARIA: 'Lataria / batida',
  VIDRO: 'Vidro / retrovisor',
  OUTRO: 'Outro problema',
} as const;
export type DamageCategory = keyof typeof DAMAGE_CATEGORIES;

export const FUEL_TYPES = ['DIESEL', 'DIESEL_S10', 'GASOLINA', 'ETANOL', 'GNV', 'ARLA'] as const;

interface AppUser {
  id: string;
  role: string;
}

export class DamageReportDto {
  @IsUUID('all', { message: 'Identificador do relato inválido.' })
  clientId: string;

  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId: string;

  @IsIn(Object.keys(DAMAGE_CATEGORIES), { message: 'Escolha o tipo do problema.' })
  category: DamageCategory;

  @IsString()
  @MinLength(3, { message: 'Descreva o problema (pelo menos 3 letras).' })
  @MaxLength(1000, { message: 'A descrição pode ter até 1.000 caracteres.' })
  description: string;

  /** O veículo pode continuar rodando com segurança? Não: NC crítica (pode bloquear o veículo). */
  @IsBoolean()
  canRun: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3, { message: 'Envie até 3 fotos.' })
  @IsString({ each: true })
  photoUrls?: string[];

  @IsDateString({}, { message: 'Data do relato inválida.' })
  reportedAt: string;
}

export class FuelRecordDto {
  @IsUUID('all', { message: 'Identificador do abastecimento inválido.' })
  clientId: string;

  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId: string;

  @IsInt({ message: 'Informe o km do painel (número inteiro).' })
  @Min(0)
  @Max(MAX_KM, { message: 'O km está alto demais. Confira o número.' })
  odometerKm: number;

  @IsNumber({}, { message: 'Informe os litros.' })
  @Min(0.1, { message: 'Informe os litros abastecidos.' })
  @Max(2000, { message: 'Litros acima do possível. Confira o número.' })
  liters: number;

  @IsOptional()
  @IsNumber({}, { message: 'Valor inválido.' })
  @Min(0)
  @Max(100_000, { message: 'Valor alto demais. Confira o número.' })
  totalCost?: number;

  @IsOptional()
  @IsIn(FUEL_TYPES, { message: 'Combustível inválido.' })
  fuelType?: (typeof FUEL_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  station?: string;

  @IsOptional()
  @IsBoolean()
  fullTank?: boolean;

  @IsOptional()
  @IsString()
  photoUrl?: string;

  @IsDateString({}, { message: 'Data do abastecimento inválida.' })
  filledAt: string;
}

export class FuelQueryDto extends ReportQueryDto {
  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string;
}

/** Data do celular: não pode estar no futuro (com tolerância) nem ser inválida. */
export function checkDeviceDate(iso: string, now = new Date()): Date {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw new BadRequestException('Data inválida.');
  if (at.getTime() - now.getTime() > FUTURE_TOLERANCE_MS) throw new BadRequestException('A data está no futuro. Confira a data e a hora do celular.');
  return at;
}

export interface FuelRow {
  id: string;
  vehicleId: string;
  odometerKm: number;
  liters: number;
  totalCost: number | null;
  fullTank: boolean;
  filledAt: Date;
}

/** Consumo plausível de um veículo da frota (de caminhão pesado a carro pequeno). */
export const MIN_KM_PER_LITER = 0.5;
export const MAX_KM_PER_LITER = 40;

/**
 * Consumo de cada abastecimento: km rodados desde o tanque cheio anterior do mesmo veículo, divididos pelos litros
 * colocados desde então (inclusive este). Só sai em tanque cheio com tanque cheio anterior; km que não sobe dá vazio.
 */
export function fuelConsumption(rows: FuelRow[]): Map<string, { kmDriven: number; kmPerLiter: number } | null> {
  const result = new Map<string, { kmDriven: number; kmPerLiter: number } | null>();
  const byVehicle = new Map<string, FuelRow[]>();
  for (const row of rows) byVehicle.set(row.vehicleId, [...(byVehicle.get(row.vehicleId) ?? []), row]);
  for (const list of byVehicle.values()) {
    list.sort((a, b) => a.filledAt.getTime() - b.filledAt.getTime() || a.odometerKm - b.odometerKm);
    let lastFull: FuelRow | null = null;
    let litersSince = 0;
    for (const row of list) {
      litersSince += row.liters;
      if (!row.fullTank) {
        result.set(row.id, null);
        continue;
      }
      const km = lastFull ? row.odometerKm - lastFull.odometerKm : 0;
      const kmPerLiter = lastFull && km > 0 && litersSince > 0 ? km / litersSince : null;
      // Fora de [MIN, MAX] km/l é quase sempre km digitado errado (um zero a mais): fica vazio para não distorcer a média.
      result.set(row.id, kmPerLiter != null && kmPerLiter >= MIN_KM_PER_LITER && kmPerLiter <= MAX_KM_PER_LITER ? { kmDriven: km, kmPerLiter: Math.round(kmPerLiter * 100) / 100 } : null);
      lastFull = row;
      litersSince = 0;
    }
  }
  return result;
}

@Injectable()
export class FieldReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly cls: ClsService,
  ) {}

  private requireTenant(): string {
    const tenantId = this.cls.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }

  private async driver(userId: string): Promise<{ id: string; name: string }> {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    if (!account?.employeeId) throw new BadRequestException('Seu usuário não está vinculado a um colaborador. Peça ao gestor para fazer o vínculo.');
    const employee = await this.prisma.employee.findFirst({ where: { id: account.employeeId, isActive: true }, select: { id: true, name: true } });
    if (!employee) throw new ForbiddenException('Seu cadastro de colaborador está inativo. Procure o gestor.');
    return employee;
  }

  private async activeVehicle(id: string) {
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id, isActive: true }, select: { id: true, status: true } });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
    return vehicle;
  }

  private checkPhotos(urls: string[], tenantId: string) {
    for (const url of urls) {
      if (!this.storage.isChecklistPhotoUrl(url, tenantId)) throw new BadRequestException('Uma das fotos não foi enviada por esta plataforma. Envie a foto de novo.');
    }
  }

  /**
   * Avaria relatada pelo motorista a qualquer hora (fora do checklist): abre uma NC no veículo, com as fotos e a
   * descrição. "Não pode rodar" abre NC crítica (bloqueia o veículo se a empresa usa o bloqueio automático).
   * O mesmo relato reenviado (sem internet) não abre outra NC.
   */
  async reportDamage(dto: DamageReportDto, user: AppUser) {
    const tenantId = this.requireTenant();
    const reportedAt = checkDeviceDate(dto.reportedAt);
    const existing = await this.prisma.nonConformity.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true } });
    if (existing) return { status: 'DUPLICATE' as const, clientId: dto.clientId, ncId: existing.id };

    const driver = await this.driver(user.id);
    const vehicle = await this.activeVehicle(dto.vehicleId);
    const photoUrls = (dto.photoUrls ?? []).filter(Boolean);
    this.checkPhotos(photoUrls, tenantId);
    const description = dto.description.replace(/\s+/g, ' ').trim();
    if (description.length < 3) throw new BadRequestException('Descreva o problema (pelo menos 3 letras).');

    try {
      const nc = await this.prisma.$transaction(async (tx) => {
        const created = await tx.nonConformity.create({
          data: {
            tenantId,
            vehicleId: vehicle.id,
            source: 'RELATO',
            clientId: dto.clientId,
            severity: dto.canRun ? 'MEDIUM' : 'CRITICAL',
            status: 'OPEN',
            reportCategory: dto.category,
            reportText: description,
            reportPhotoUrls: photoUrls,
            reportedById: driver.id,
            reportedByName: driver.name,
            lastOccurrenceAt: reportedAt,
          },
        });
        // Como na inspeção: o status do veículo só piora com a chegada do relato.
        const active = await tx.nonConformity.findMany({ where: { vehicleId: vehicle.id, status: { in: ACTIVE_NC_STATUSES } }, select: { severity: true } });
        const status = escalateVehicleStatus(vehicle.status, vehicleStatusFromActiveNcs(active.map((nc) => nc.severity), await autoBlockCriticalNc(tx, tenantId)));
        if (status !== vehicle.status) await tx.vehicle.update({ where: { id: vehicle.id }, data: { status } });
        return created;
      }, TRANSACTION);
      return { status: 'CREATED' as const, clientId: dto.clientId, ncId: nc.id };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const duplicate = await this.prisma.nonConformity.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true } });
        if (duplicate) return { status: 'DUPLICATE' as const, clientId: dto.clientId, ncId: duplicate.id };
      }
      throw error;
    }
  }

  /** Abastecimento: grava uma vez por clientId e sobe o km do veículo (nunca desce), como a inspeção e a rota. */
  async saveFuel(dto: FuelRecordDto, user: AppUser) {
    const tenantId = this.requireTenant();
    const filledAt = checkDeviceDate(dto.filledAt);
    const existing = await this.prisma.fuelRecord.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true } });
    if (existing) return { status: 'DUPLICATE' as const, clientId: dto.clientId, id: existing.id };

    const driver = await this.driver(user.id);
    const vehicle = await this.activeVehicle(dto.vehicleId);
    if (dto.photoUrl) this.checkPhotos([dto.photoUrl], tenantId);

    try {
      const record = await this.prisma.$transaction(async (tx) => {
        const created = await tx.fuelRecord.create({
          data: {
            tenantId,
            vehicleId: vehicle.id,
            driverId: driver.id,
            clientId: dto.clientId,
            odometerKm: dto.odometerKm,
            liters: Math.round(dto.liters * 100) / 100,
            totalCost: dto.totalCost != null ? Math.round(dto.totalCost * 100) / 100 : null,
            fuelType: dto.fuelType ?? null,
            station: dto.station?.replace(/\s+/g, ' ').trim() || null,
            fullTank: dto.fullTank ?? true,
            photoUrl: dto.photoUrl ?? null,
            filledAt,
          },
        });
        // Km com salto absurdo (um zero a mais) fica no abastecimento, mas não vira o km do veículo.
        await tx.vehicle.updateMany({ where: raiseMileageWhere(vehicle.id, dto.odometerKm), data: { mileage: dto.odometerKm } });
        return created;
      }, TRANSACTION);
      return { status: 'CREATED' as const, clientId: dto.clientId, id: record.id };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const duplicate = await this.prisma.fuelRecord.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true } });
        if (duplicate) return { status: 'DUPLICATE' as const, clientId: dto.clientId, id: duplicate.id };
      }
      throw error;
    }
  }

  /**
   * Avisos para o celular do motorista: NCs abertas ou resolvidas desde [since] nos veículos que ele usou nos últimos
   * 7 dias (inspeção, rota ou abastecimento). Não avisa a NC que ele mesmo abriu. Sem [since]: só devolve a hora do
   * servidor (o app começa a contar dali, sem avisar o passado).
   */
  async alerts(user: AppUser, sinceIso?: string, now = new Date()) {
    const serverTime = now.toISOString();
    const since = sinceIso ? new Date(sinceIso) : null;
    if (!since || Number.isNaN(since.getTime())) return { serverTime, items: [] };
    // No máximo 3 dias para trás: celular desligado por semanas não recebe uma enxurrada de avisos velhos.
    const from = new Date(Math.max(since.getTime(), now.getTime() - 3 * 24 * 60 * 60 * 1000));
    const driver = await this.driver(user.id);
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [inspections, legs, fuel] = await Promise.all([
      this.prisma.checklist.findMany({ where: { driverId: driver.id, createdAt: { gte: week } }, select: { vehicleId: true }, distinct: ['vehicleId'] }),
      this.prisma.routeLeg.findMany({ where: { driverId: driver.id, startedAt: { gte: week } }, select: { vehicleId: true }, distinct: ['vehicleId'] }),
      this.prisma.fuelRecord.findMany({ where: { driverId: driver.id, filledAt: { gte: week } }, select: { vehicleId: true }, distinct: ['vehicleId'] }),
    ]);
    const vehicleIds = [...new Set([...inspections, ...legs, ...fuel].map((row) => row.vehicleId))];
    if (!vehicleIds.length) return { serverTime, items: [] };
    const ncs = await this.prisma.nonConformity.findMany({
      where: { vehicleId: { in: vehicleIds }, OR: [{ createdAt: { gt: from } }, { resolvedAt: { gt: from } }] },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        severity: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        source: true,
        reportCategory: true,
        reportedById: true,
        item: { select: { text: true } },
        answer: { select: { itemText: true, checklist: { select: { driverId: true } } } },
        vehicle: { select: { plate: true, prefix: true } },
      },
    });
    const items = ncs.flatMap((nc) => {
      const text = nc.answer?.itemText ?? nc.item?.text ?? `Avaria relatada: ${DAMAGE_CATEGORIES[nc.reportCategory as DamageCategory] ?? 'Avaria'}`;
      const vehicleLabel = nc.vehicle ? (nc.vehicle.prefix ? `${nc.vehicle.plate} · ${nc.vehicle.prefix}` : nc.vehicle.plate) : 'Veículo';
      const mine = nc.reportedById === driver.id || nc.answer?.checklist?.driverId === driver.id;
      const out: { id: string; kind: 'OPENED' | 'RESOLVED'; ncId: string; vehicleLabel: string; text: string; severity: string; at: string }[] = [];
      if (nc.createdAt > from && !mine) out.push({ id: `${nc.id}:OPENED`, kind: 'OPENED', ncId: nc.id, vehicleLabel, text, severity: nc.severity, at: nc.createdAt.toISOString() });
      if (nc.resolvedAt && nc.resolvedAt > from && ['RESOLVED', 'CLOSED'].includes(nc.status)) {
        out.push({ id: `${nc.id}:RESOLVED`, kind: 'RESOLVED', ncId: nc.id, vehicleLabel, text, severity: nc.severity, at: nc.resolvedAt.toISOString() });
      }
      return out;
    });
    return { serverTime, items };
  }

  /**
   * Abastecimentos do período para o portal, com o consumo (km/l) e o preço por litro de cada um e o resumo por
   * veículo. O consumo usa também o tanque cheio anterior ao período (senão o primeiro do período ficaria vazio).
   */
  async listFuel(query: FuelQueryDto) {
    const range = resolveReportRange(query, new Date(), dashboardTimeZone());
    const scope: Prisma.FuelRecordWhereInput = {
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.unitId ? { vehicle: { fleet: { unitId: query.unitId } } } : {}),
    };
    const rows = await this.prisma.fuelRecord.findMany({
      where: { ...scope, ...(range.to ? { filledAt: { lt: range.to } } : {}) },
      orderBy: { filledAt: 'desc' },
      take: 3000,
      include: {
        vehicle: { select: { id: true, plate: true, prefix: true, model: true } },
        driver: { select: { id: true, name: true } },
      },
    });
    const consumption = fuelConsumption(rows);
    const inRange = rows.filter((row) => !range.from || row.filledAt >= range.from);
    const records = inRange.map((row) => ({
      id: row.id,
      filledAt: row.filledAt.toISOString(),
      vehicle: row.vehicle,
      driver: row.driver,
      odometerKm: row.odometerKm,
      liters: row.liters,
      totalCost: row.totalCost,
      pricePerLiter: row.totalCost != null && row.liters > 0 ? Math.round((row.totalCost / row.liters) * 100) / 100 : null,
      fuelType: row.fuelType,
      station: row.station,
      fullTank: row.fullTank,
      photoUrl: row.photoUrl,
      kmDriven: consumption.get(row.id)?.kmDriven ?? null,
      kmPerLiter: consumption.get(row.id)?.kmPerLiter ?? null,
    }));

    const byVehicle = new Map<string, { vehicle: (typeof records)[number]['vehicle']; liters: number; cost: number; count: number; km: number; litersMeasured: number }>();
    for (const r of records) {
      const v = byVehicle.get(r.vehicle.id) ?? { vehicle: r.vehicle, liters: 0, cost: 0, count: 0, km: 0, litersMeasured: 0 };
      v.liters += r.liters;
      v.cost += r.totalCost ?? 0;
      v.count += 1;
      if (r.kmDriven != null && r.kmPerLiter) {
        v.km += r.kmDriven;
        v.litersMeasured += r.kmDriven / r.kmPerLiter;
      }
      byVehicle.set(r.vehicle.id, v);
    }
    const vehicles = [...byVehicle.values()]
      .map((v) => ({
        vehicle: v.vehicle,
        count: v.count,
        liters: Math.round(v.liters * 100) / 100,
        totalCost: Math.round(v.cost * 100) / 100,
        kmPerLiter: v.litersMeasured > 0 ? Math.round((v.km / v.litersMeasured) * 100) / 100 : null,
      }))
      .sort((a, b) => b.liters - a.liters);
    const totals = {
      count: records.length,
      liters: Math.round(records.reduce((sum, r) => sum + r.liters, 0) * 100) / 100,
      totalCost: Math.round(records.reduce((sum, r) => sum + (r.totalCost ?? 0), 0) * 100) / 100,
    };
    return { records, vehicles, totals };
  }
}

const userOf = (req: Request) => req.user as AppUser;

/** Relato de avaria e abastecimento enviados pelo app (o envio sem internet pode se repetir sem duplicar). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('mobile')
export class FieldReportsController {
  constructor(private readonly service: FieldReportsService) {}

  /** Avaria relatada pelo motorista: abre NC. 201 ao criar; 200 se já tinha recebido. */
  @Post('damage-reports')
  @Roles(...DRIVER_ROLES)
  async damage(@Body() dto: DamageReportDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.reportDamage(dto, userOf(req));
    if (result.status !== 'CREATED') res.status(HttpStatus.OK);
    return result;
  }

  /** Avisos de NC (aberta ou resolvida) nos veículos que o motorista usou, desde [since] (ISO). */
  @Get('alerts')
  @Roles(...DRIVER_ROLES)
  alerts(@Query('since') since: string | undefined, @Req() req: Request) {
    return this.service.alerts(userOf(req), since);
  }

  /** Abastecimento. 201 ao criar; 200 se já tinha recebido. */
  @Post('fuel-records')
  @Roles(...DRIVER_ROLES)
  async fuel(@Body() dto: FuelRecordDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.saveFuel(dto, userOf(req));
    if (result.status !== 'CREATED') res.status(HttpStatus.OK);
    return result;
  }
}

/** Abastecimentos no portal (lista, consumo e resumo por veículo). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('fuel-records')
export class FuelRecordsController {
  constructor(private readonly service: FieldReportsService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list(@Query() query: FuelQueryDto) {
    return this.service.listFuel(query);
  }
}
