import { Controller, ForbiddenException, Get, Injectable, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { TodayService } from '../dashboard/today';
import { ExpirationService } from '../expiration/expiration';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';

/** Quem vê a aba Gestão do app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;

/** Km rodados dos trechos fechados (ignora leituras negativas, que já são barradas na gravação). */
export function kmDriven(legs: { startKm: number; endKm: number | null }[]): number {
  return legs.reduce((sum, leg) => sum + (leg.endKm != null && leg.endKm > leg.startKm ? leg.endKm - leg.startKm : 0), 0);
}

/** Só a sessão do app confirmada com a senha do portal (ou o próprio portal) abre a aba Gestão. */
export function assertManagerSession(user: { channel?: string | null } | undefined) {
  if (user?.channel === 'app') throw new ForbiddenException({ statusCode: 403, message: 'Entre de novo no app com a senha do portal.', code: 'PASSWORD_REQUIRED' });
}

@Injectable()
export class ManagerPanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly today: TodayService,
    private readonly expirations: ExpirationService,
  ) {}

  /** Indicadores da aba Gestão: o Painel do dia do portal, NCs por gravidade, vencimentos e a última semana. */
  async panel(now = new Date()) {
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const startToday = startOfDayInTimeZone(now, dashboardTimeZone());
    const [day, expirations, ncs, pendingExtra, legs, checklists, fuel, legsToday, checkedToday] = await Promise.all([
      this.today.today(now),
      this.expirations.list(30, now),
      this.prisma.nonConformity.groupBy({ by: ['severity'], where: { status: { in: ACTIVE_NC_STATUSES }, vehicle: { isActive: true } }, _count: { _all: true } }),
      this.prisma.extraShift.count({ where: { status: 'PENDENTE' } }),
      this.prisma.routeLeg.findMany({ where: { endedAt: { gte: weekAgo } }, select: { startKm: true, endKm: true } }),
      this.prisma.checklist.count({ where: { completedAt: { gte: weekAgo } } }),
      this.prisma.fuelRecord.aggregate({ where: { createdAt: { gte: weekAgo } }, _sum: { liters: true, totalCost: true } }),
      this.prisma.routeLeg.findMany({ where: { startedAt: { gte: startToday } }, select: { driverId: true, startKm: true, endKm: true, endedAt: true } }),
      this.prisma.checklist.findMany({ where: { completedAt: { gte: startToday } }, select: { driverId: true }, distinct: ['driverId'] }),
    ]);
    // Motoristas em atividade hoje: fizeram checklist ou saíram em rota.
    const activeToday = new Set([...legsToday.map((l) => l.driverId), ...checkedToday.map((c) => c.driverId)]).size;
    const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, ncs.find((n) => n.severity === s)?._count._all ?? 0]));
    return {
      day: day.day,
      updatedAt: day.updatedAt,
      checklists: day.checklists,
      inRoute: day.inRoute.now,
      today: { activeDrivers: activeToday, kmDriven: kmDriven(legsToday), trips: legsToday.length, openTrips: legsToday.filter((l) => !l.endedAt).length },
      notStarted: day.notStarted,
      fleet: { total: day.fleet.total, released: day.fleet.released, attention: day.fleet.attention, blocked: day.fleet.blocked, list: day.fleet.list.slice(0, 10) },
      ncs: { total: Object.values(bySeverity).reduce((a, b) => a + b, 0), bySeverity },
      alerts: {
        forgottenRoutes: day.forgottenRoutes.slice(0, 10),
        submissionIssues: day.submissionIssues.slice(0, 10),
        pendingExtraShifts: pendingExtra,
      },
      expirations: { counts: expirations.counts, items: expirations.items.slice(0, 15) },
      week: {
        kmDriven: kmDriven(legs),
        trips: legs.length,
        checklists,
        fuelLiters: Math.round((fuel._sum.liters ?? 0) * 10) / 10,
        fuelCost: fuel._sum.totalCost != null ? Math.round(fuel._sum.totalCost * 100) / 100 : null,
      },
    };
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerPanelController {
  constructor(private readonly service: ManagerPanelService) {}

  @Get('painel')
  panel(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.panel();
  }
}
