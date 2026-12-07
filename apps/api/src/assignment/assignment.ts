import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { Request } from 'express';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = 'Data inválida. Use AAAA-MM-DD.';
const DAY_MS = 24 * 60 * 60 * 1000;

export class AssignmentDayQuery {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  day: string;
}

/** Escala de um motorista num dia. Tudo vazio apaga a escala dele naquele dia. */
export class SaveAssignmentDto {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  day: string;

  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId: string;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  destinationName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;
}

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

export class AssignmentMonthQuery {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;
}

/** Escala de um motorista em vários dias de uma vez (ex.: o mês todo, de segunda a sábado). */
export class BulkAssignmentDto {
  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  to: string;

  /** Dias da semana: 0 = domingo ... 6 = sábado. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um dia da semana.' })
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays: number[];

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  destinationName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  /** true: substitui a escala que já existe nesses dias; false: só preenche os dias vazios. */
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;

  /** true: apaga a escala do motorista nesses dias (os outros campos são ignorados). */
  @IsOptional()
  @IsBoolean()
  clear?: boolean;
}

/** Dias entre [from] e [to] (inclusive) que caem nos dias da semana pedidos. No máximo 62 dias. */
export function daysInRange(from: string, to: string, weekdays: number[]): string[] {
  const start = dayDate(from).getTime();
  const end = dayDate(to).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) throw new BadRequestException('Período inválido: a data final precisa ser igual ou depois da inicial.');
  if ((end - start) / DAY_MS > 61) throw new BadRequestException('Período longo demais: escolha até 62 dias (ex.: um mês).');
  const wanted = new Set(weekdays);
  const days: string[] = [];
  for (let at = start; at <= end; at += DAY_MS) {
    const date = new Date(at);
    if (wanted.has(date.getUTCDay())) days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

/** Todos os dias do mês "2026-12". */
export function monthDays(month: string): string[] {
  const [year, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export class CopyAssignmentsDto {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  to: string;
}

/** "2026-12-07" vira a data gravada (coluna só de dia). */
export const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** Texto limpo; vazio vira null. */
export const clean = (value: string | null | undefined, max: number) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;

/**
 * Situação da escala no dia: o motorista ainda não saiu, saiu com o veículo escalado ou saiu com outro.
 * [legs]: destinos do motorista no dia, do primeiro ao último.
 */
export function realization(assignedVehicleId: string | null, legs: { vehicleId: string; startedAt: Date }[]) {
  if (!legs.length) return { state: 'NAO_SAIU' as const, startedAt: null, vehicleId: null };
  const first = legs[0];
  const used = legs.map((l) => l.vehicleId);
  const state = !assignedVehicleId || used.includes(assignedVehicleId) ? ('SAIU' as const) : ('OUTRO_VEICULO' as const);
  return { state, startedAt: first.startedAt.toISOString(), vehicleId: first.vehicleId };
}

const vehicleLabel = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

@Injectable()
export class AssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  private requireTenant(): string {
    const tenantId = this.cls.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }

  /** Motoristas da escala: colaboradores ativos com função de motorista ou com acesso de motorista ao app. */
  private drivers() {
    return this.prisma.employee.findMany({
      where: { isActive: true, OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }] },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, matricula: true },
    });
  }

  /**
   * Tela da escala de um dia: os motoristas, os veículos e frentes para escolher, a escala gravada e, para cada
   * motorista, se ele já saiu (e com qual veículo), pelas rotas do dia no fuso da empresa.
   */
  async day(day: string) {
    const timeZone = dashboardTimeZone();
    const date = dayDate(day);
    const [drivers, vehicles, fronts, rows, legs] = await Promise.all([
      this.drivers(),
      this.prisma.vehicle.findMany({
        where: { isActive: true, fleet: { isActive: true } },
        orderBy: { plate: 'asc' },
        select: { id: true, plate: true, prefix: true, fleet: { select: { unitId: true } } },
      }),
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } }),
      this.prisma.assignment.findMany({ where: { day: date } }),
      // Rotas que começaram no dia (com folga de um dia para os dois lados; o filtro exato é pelo dia local).
      this.prisma.routeLeg.findMany({
        where: { startedAt: { gte: new Date(date.getTime() - DAY_MS), lt: new Date(date.getTime() + 2 * DAY_MS) } },
        orderBy: { startedAt: 'asc' },
        select: { driverId: true, vehicleId: true, startedAt: true },
      }),
    ]);
    const legsByDriver = new Map<string, { vehicleId: string; startedAt: Date }[]>();
    for (const leg of legs) {
      if (localDay(leg.startedAt, timeZone) !== day) continue;
      legsByDriver.set(leg.driverId, [...(legsByDriver.get(leg.driverId) ?? []), leg]);
    }
    const byDriver = new Map(rows.map((row) => [row.driverId, row]));
    return {
      day,
      today: localDay(new Date(), timeZone),
      vehicles: vehicles.map((v) => ({ id: v.id, label: vehicleLabel(v), unitId: v.fleet.unitId })),
      fronts,
      rows: drivers.map((driver) => {
        const row = byDriver.get(driver.id);
        return {
          driver,
          assignment: row
            ? { id: row.id, vehicleId: row.vehicleId, workFrontId: row.workFrontId, destinationName: row.destinationName, notes: row.notes, updatedByName: row.updatedByName }
            : null,
          realization: realization(row?.vehicleId ?? null, legsByDriver.get(driver.id) ?? []),
        };
      }),
    };
  }

  private async actorName(userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } });
    return user?.name ?? null;
  }

  /** Grava (ou apaga, se vier tudo vazio) a escala de um motorista num dia. A frente precisa ser do contrato do veículo. */
  async save(dto: SaveAssignmentDto, userId: string) {
    const tenantId = this.requireTenant();
    const driver = await this.prisma.employee.findFirst({ where: { id: dto.driverId, isActive: true }, select: { id: true } });
    if (!driver) throw new NotFoundException('Motorista não encontrado ou inativo.');
    const destinationName = clean(dto.destinationName, 120);
    const notes = clean(dto.notes, 300);
    const date = dayDate(dto.day);
    if (!dto.vehicleId && !dto.workFrontId && !destinationName && !notes) {
      await this.prisma.assignment.deleteMany({ where: { day: date, driverId: driver.id } });
      return { removed: true };
    }
    let unitId: string | null = null;
    if (dto.vehicleId) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id: dto.vehicleId, isActive: true }, select: { fleet: { select: { unitId: true } } } });
      if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
      unitId = vehicle.fleet.unitId;
    }
    if (dto.workFrontId) {
      const front = await this.prisma.workFront.findFirst({ where: { id: dto.workFrontId, isActive: true }, select: { unitId: true } });
      if (!front) throw new NotFoundException('Frente de trabalho não encontrada.');
      if (unitId && front.unitId !== unitId) throw new BadRequestException('A frente de trabalho é de outro contrato. Escolha uma frente do contrato do veículo.');
    }
    const data = {
      vehicleId: dto.vehicleId ?? null,
      workFrontId: dto.workFrontId ?? null,
      destinationName,
      notes,
      updatedByName: await this.actorName(userId),
    };
    return this.prisma.assignment.upsert({
      where: { tenantId_day_driverId: { tenantId, day: date, driverId: driver.id } },
      create: { tenantId, day: date, driverId: driver.id, ...data },
      update: data,
    });
  }

  async remove(id: string) {
    const row = await this.prisma.assignment.findFirst({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException('Escala não encontrada.');
    await this.prisma.assignment.delete({ where: { id: row.id } });
    return { ok: true };
  }

  /** Copia a escala de um dia para outro, só para os motoristas que ainda não têm escala no dia de destino. */
  async copy(dto: CopyAssignmentsDto, userId: string) {
    const tenantId = this.requireTenant();
    if (dto.from === dto.to) throw new BadRequestException('Escolha dias diferentes para copiar.');
    const [source, existing] = await Promise.all([
      this.prisma.assignment.findMany({ where: { day: dayDate(dto.from), driver: { isActive: true } } }),
      this.prisma.assignment.findMany({ where: { day: dayDate(dto.to) }, select: { driverId: true } }),
    ]);
    const taken = new Set(existing.map((row) => row.driverId));
    const toCreate = source.filter((row) => !taken.has(row.driverId));
    if (toCreate.length) {
      const updatedByName = await this.actorName(userId);
      await this.prisma.assignment.createMany({
        data: toCreate.map((row) => ({
          tenantId,
          day: dayDate(dto.to),
          driverId: row.driverId,
          vehicleId: row.vehicleId,
          workFrontId: row.workFrontId,
          destinationName: row.destinationName,
          notes: row.notes,
          updatedByName,
        })),
        skipDuplicates: true,
      });
    }
    return { copied: toCreate.length, kept: source.length - toCreate.length };
  }

  /** Confere motorista, veículo e frente (do contrato do veículo). Usado no dia e no período. */
  private async checkRefs(driverId: string, vehicleId?: string | null, workFrontId?: string | null) {
    const driver = await this.prisma.employee.findFirst({ where: { id: driverId, isActive: true }, select: { id: true } });
    if (!driver) throw new NotFoundException('Motorista não encontrado ou inativo.');
    let unitId: string | null = null;
    if (vehicleId) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id: vehicleId, isActive: true }, select: { fleet: { select: { unitId: true } } } });
      if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
      unitId = vehicle.fleet.unitId;
    }
    if (workFrontId) {
      const front = await this.prisma.workFront.findFirst({ where: { id: workFrontId, isActive: true }, select: { unitId: true } });
      if (!front) throw new NotFoundException('Frente de trabalho não encontrada.');
      if (unitId && front.unitId !== unitId) throw new BadRequestException('A frente de trabalho é de outro contrato. Escolha uma frente do contrato do veículo.');
    }
    return driver.id;
  }

  /**
   * Escala de um motorista em vários dias (o mês, de segunda a sábado, por exemplo). Sem [overwrite], só preenche os
   * dias que ainda não têm escala; com [clear], apaga a escala desses dias.
   */
  async bulk(dto: BulkAssignmentDto, userId: string) {
    const tenantId = this.requireTenant();
    const days = daysInRange(dto.from, dto.to, dto.weekdays);
    if (dto.clear) {
      const driver = await this.prisma.employee.findFirst({ where: { id: dto.driverId }, select: { id: true } });
      if (!driver) throw new NotFoundException('Motorista não encontrado.');
      const removed = await this.prisma.assignment.deleteMany({ where: { driverId: driver.id, day: { in: days.map(dayDate) } } });
      return { saved: 0, kept: 0, removed: removed.count };
    }
    const destinationName = clean(dto.destinationName, 120);
    const notes = clean(dto.notes, 300);
    if (!dto.vehicleId && !dto.workFrontId && !destinationName && !notes) throw new BadRequestException('Escolha o veículo, a frente, o destino ou a observação.');
    const driverId = await this.checkRefs(dto.driverId, dto.vehicleId, dto.workFrontId);
    const existing = await this.prisma.assignment.findMany({ where: { driverId, day: { in: days.map(dayDate) } }, select: { day: true } });
    const taken = new Set(existing.map((row) => row.day.toISOString().slice(0, 10)));
    const target = dto.overwrite ? days : days.filter((day) => !taken.has(day));
    const data = { vehicleId: dto.vehicleId ?? null, workFrontId: dto.workFrontId ?? null, destinationName, notes, updatedByName: await this.actorName(userId) };
    await this.prisma.$transaction(async (tx) => {
      if (dto.overwrite && taken.size) await tx.assignment.deleteMany({ where: { driverId, day: { in: [...taken].map(dayDate) } } });
      if (target.length) await tx.assignment.createMany({ data: target.map((day) => ({ tenantId, driverId, day: dayDate(day), ...data })), skipDuplicates: true });
    }, { maxWait: 10_000, timeout: 20_000 });
    return { saved: target.length, kept: days.length - target.length, removed: 0 };
  }

  /** Visão do mês: para cada motorista, o veículo (e se tem destino) de cada dia que tem escala. */
  async month(month: string) {
    const days = monthDays(month);
    const [drivers, rows] = await Promise.all([
      this.drivers(),
      this.prisma.assignment.findMany({
        where: { day: { gte: dayDate(days[0]), lte: dayDate(days[days.length - 1]) } },
        select: { driverId: true, day: true, destinationName: true, workFront: { select: { name: true } }, vehicle: { select: { plate: true, prefix: true } } },
      }),
    ]);
    const cells = new Map<string, Record<string, { vehicle: string | null; front: string | null; destination: string | null }>>();
    for (const row of rows) {
      const byDay = cells.get(row.driverId) ?? {};
      byDay[row.day.toISOString().slice(0, 10)] = {
        vehicle: row.vehicle ? row.vehicle.prefix || row.vehicle.plate : null,
        front: row.workFront?.name ?? null,
        destination: row.destinationName,
      };
      cells.set(row.driverId, byDay);
    }
    return { month, days, rows: drivers.map((driver) => ({ driver, days: cells.get(driver.id) ?? {} })) };
  }

  /** Escala de hoje (fuso da empresa) do colaborador ligado ao usuário, para o app. */
  async todayFor(userId: string, now = new Date()) {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    if (!account?.employeeId) return null;
    const day = localDay(now, dashboardTimeZone());
    const row = await this.prisma.assignment.findFirst({
      where: { day: dayDate(day), driverId: account.employeeId },
      include: { vehicle: { select: { id: true, plate: true, prefix: true, isActive: true } }, workFront: { select: { id: true, name: true, isActive: true } } },
    });
    if (!row) return null;
    const vehicle = row.vehicle?.isActive ? row.vehicle : null;
    const front = row.workFront?.isActive ? row.workFront : null;
    return {
      day,
      vehicleId: vehicle?.id ?? null,
      vehicleLabel: vehicle ? vehicleLabel(vehicle) : null,
      workFrontId: front?.id ?? null,
      workFrontName: front?.name ?? null,
      destinationName: row.destinationName,
      notes: row.notes,
    };
  }
}

const userIdOf = (req: Request) => (req.user as { id: string }).id;

/** Escala do dia (portal): gestor e supervisor organizam veículo, frente e destino de cada motorista. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...OPERATION_ROLES)
@Controller('assignments')
export class AssignmentController {
  constructor(private readonly service: AssignmentService) {}

  @Get()
  day(@Query() query: AssignmentDayQuery) {
    return this.service.day(query.day);
  }

  @Put()
  save(@Body() dto: SaveAssignmentDto, @Req() req: Request) {
    return this.service.save(dto, userIdOf(req));
  }

  @Get('month')
  month(@Query() query: AssignmentMonthQuery) {
    return this.service.month(query.month);
  }

  @Post('bulk')
  bulk(@Body() dto: BulkAssignmentDto, @Req() req: Request) {
    return this.service.bulk(dto, userIdOf(req));
  }

  @Post('copy')
  copy(@Body() dto: CopyAssignmentsDto, @Req() req: Request) {
    return this.service.copy(dto, userIdOf(req));
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}

@Module({ controllers: [AssignmentController], providers: [AssignmentService], exports: [AssignmentService] })
export class AssignmentModule {}
