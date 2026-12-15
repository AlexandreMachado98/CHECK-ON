import { Body, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { DRIVING_TAGS } from '../driving/driving-rules';
import { DrivingService } from '../driving/driving.service';
import { TreatDrivingFeedbackDto } from '../driving/dto/driving.dto';
import { assertManagerSession } from './manager-panel';
import { ncTitle } from './manager-actions';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);
const kmOf = (l: { startKm: number; endKm: number | null }) => (l.endKm != null && l.endKm >= l.startKm ? l.endKm - l.startKm : 0);

/** Desempenho de cada motorista no período (função pura, testável): km, trechos, inspeções e nota dos passageiros. */
export function driverPerformance(input: {
  drivers: { id: string; name: string; avatar: string | null }[];
  legs: { driverId: string; startKm: number; endKm: number | null }[];
  checklists: { driverId: string | null; problems: number }[];
  ratings: { driverId: string | null; rating: number }[];
}) {
  return input.drivers
    .map((d) => {
      const legs = input.legs.filter((l) => l.driverId === d.id);
      const checks = input.checklists.filter((c) => c.driverId === d.id);
      const ratings = input.ratings.filter((r) => r.driverId === d.id);
      return {
        driver: d,
        kmDriven: legs.reduce((s, l) => s + kmOf(l), 0),
        trips: legs.length,
        inspections: checks.length,
        inspectionsWithProblems: checks.filter((c) => c.problems > 0).length,
        ratings: ratings.length,
        ratingAverage: ratings.length ? Math.round((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length) * 10) / 10 : null,
      };
    })
    .sort((a, b) => b.kmDriven - a.kmDriven || b.inspections - a.inspections || a.driver.name.localeCompare(b.driver.name));
}

@Injectable()
export class ManagerInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ficha do veículo: situação, NCs abertas, últimas inspeções, abastecimentos e viagens. */
  async vehicle(id: string) {
    const timeZone = dashboardTimeZone();
    const v = await this.prisma.vehicle.findFirst({ where: { id }, select: { id: true, plate: true, prefix: true, brand: true, model: true, status: true, mileage: true, isActive: true, fleet: { select: { name: true } } } });
    if (!v) throw new NotFoundException('Veículo não encontrado.');
    const [ncs, inspections, fuel, legs] = await Promise.all([
      this.prisma.nonConformity.findMany({
        where: { vehicleId: id, status: { in: ACTIVE_NC_STATUSES } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, severity: true, status: true, createdAt: true, reportCategory: true, item: { select: { text: true } }, answer: { select: { itemText: true } } },
      }),
      this.prisma.checklist.findMany({
        where: { vehicleId: id, completedAt: { not: null } },
        orderBy: { completedAt: 'desc' },
        take: 5,
        select: { id: true, completedAt: true, templateName: true, driver: { select: { name: true } }, _count: { select: { answers: { where: { isCompliant: false } } } } },
      }),
      this.prisma.fuelRecord.findMany({ where: { vehicleId: id }, orderBy: { filledAt: 'desc' }, take: 5, select: { id: true, filledAt: true, liters: true, totalCost: true, odometerKm: true, driver: { select: { name: true } } } }),
      this.prisma.routeLeg.findMany({ where: { vehicleId: id }, orderBy: { startedAt: 'desc' }, take: 8, select: { id: true, kind: true, originName: true, destinationName: true, startKm: true, endKm: true, startedAt: true, endedAt: true, driver: { select: { name: true } } } }),
    ]);
    const severity: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    return {
      id: v.id,
      label: label(v),
      model: [v.brand, v.model].filter(Boolean).join(' ') || null,
      fleet: v.fleet.name,
      status: v.status,
      mileage: v.mileage,
      active: v.isActive,
      ncs: ncs
        .map((nc) => ({ id: nc.id, title: ncTitle(nc), severity: nc.severity, status: nc.status, since: localDay(nc.createdAt, timeZone) }))
        .sort((a, b) => (severity[a.severity] ?? 9) - (severity[b.severity] ?? 9)),
      inspections: inspections.map((c) => ({ id: c.id, day: c.completedAt ? localDay(c.completedAt, timeZone) : null, driver: c.driver?.name ?? null, template: c.templateName, problems: c._count.answers })),
      fuel: fuel.map((f) => ({ id: f.id, day: localDay(f.filledAt, timeZone), liters: f.liters, totalCost: f.totalCost, odometerKm: f.odometerKm, driver: f.driver?.name ?? null })),
      trips: legs.map((l) => ({
        id: l.id,
        day: localDay(l.startedAt, timeZone),
        driver: l.driver.name,
        text: l.kind === 'IDA' ? `Para ${l.destinationName ?? 'destino'}` : `Volta de ${l.originName ?? 'destino'}`,
        open: !l.endedAt,
        kmDriven: l.endKm != null && l.endKm >= l.startKm ? l.endKm - l.startKm : null,
      })),
    };
  }

  /** Desempenho da equipe nos últimos [days] dias (7 ou 30). */
  async performance(days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * 86_400_000);
    const drivers = await this.prisma.employee.findMany({
      where: { isActive: true, OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }, { isRelief: true }] },
      orderBy: { name: 'asc' },
      take: 300,
      select: { id: true, name: true, avatar: true },
    });
    const ids = drivers.map((d) => d.id);
    const [legs, checklists, ratings] = await Promise.all([
      this.prisma.routeLeg.findMany({ where: { driverId: { in: ids }, startedAt: { gte: since } }, select: { driverId: true, startKm: true, endKm: true } }),
      this.prisma.checklist.findMany({ where: { driverId: { in: ids }, completedAt: { gte: since } }, select: { driverId: true, _count: { select: { answers: { where: { isCompliant: false } } } } } }),
      this.prisma.drivingFeedback.findMany({ where: { driverId: { in: ids }, createdAt: { gte: since } }, select: { driverId: true, rating: true } }),
    ]);
    const rows = driverPerformance({ drivers, legs, checklists: checklists.map((c) => ({ driverId: c.driverId, problems: c._count.answers })), ratings });
    return {
      days,
      totals: {
        kmDriven: rows.reduce((s, r) => s + r.kmDriven, 0),
        trips: rows.reduce((s, r) => s + r.trips, 0),
        inspections: rows.reduce((s, r) => s + r.inspections, 0),
      },
      drivers: rows,
    };
  }

  /** Avaliações dos passageiros dos últimos 30 dias: as que pedem tratativa (alerta e não tratadas) primeiro. */
  async ratings(now = new Date()) {
    const timeZone = dashboardTimeZone();
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const rows = await this.prisma.drivingFeedback.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, rating: true, tags: true, comment: true, alert: true, status: true, treatment: true, treatedByName: true, createdAt: true, driver: { select: { id: true, name: true } }, vehicle: { select: { plate: true, prefix: true } } },
    });
    const items = rows.map((r) => ({
      id: r.id,
      day: localDay(r.createdAt, timeZone),
      rating: r.rating,
      tags: r.tags.map((t) => DRIVING_TAGS[t as keyof typeof DRIVING_TAGS] ?? t),
      comment: r.comment,
      alert: r.alert,
      status: r.status,
      treatment: r.treatment,
      treatedBy: r.treatedByName,
      driver: r.driver,
      vehicle: label(r.vehicle),
    }));
    const pending = (i: (typeof items)[number]) => (i.alert && i.status !== 'TRATADA' ? 0 : 1);
    items.sort((a, b) => pending(a) - pending(b));
    const average = rows.length ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10) / 10 : null;
    return { average, count: rows.length, alerts: items.filter((i) => i.alert && i.status !== 'TRATADA').length, items };
  }
}

/** Ficha do veículo, desempenho da equipe e avaliações dos passageiros (supervisor, gestor, administrador e TST). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerInsightsController {
  constructor(
    private readonly service: ManagerInsightsService,
    private readonly driving: DrivingService,
  ) {}

  @Get('veiculos/:id')
  vehicle(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.vehicle(id);
  }

  @Get('desempenho')
  performance(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    const days = (req.query as { dias?: string }).dias === '30' ? 30 : 7;
    return this.service.performance(days);
  }

  @Get('avaliacoes')
  ratings(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.ratings();
  }

  /** Tratar a avaliação (a mesma regra do portal: tratada pede o que foi feito). */
  @Patch('avaliacoes/:id')
  async treat(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreatDrivingFeedbackDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    await this.driving.treat(id, dto, { id: (req.user as { id: string }).id });
    return { ok: true };
  }
}
