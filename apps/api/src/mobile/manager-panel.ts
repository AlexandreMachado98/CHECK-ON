import { Controller, ForbiddenException, Get, Injectable, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { TodayService } from '../dashboard/today';
import { ExpirationService } from '../expiration/expiration';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';
import { ncTitle } from './manager-actions';
import { EXTRA_REASONS } from '../assignment/extra-shift';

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

  /**
   * Avisos de gestão desde [since]: NC crítica ou alta nova (com o veículo bloqueado), aviso de trabalho fora da escala
   * pendente e rota esquecida aberta. Sem [since], só devolve a hora do servidor (o app começa a contar dali).
   */
  async alerts(sinceIso?: string, now = new Date()) {
    const serverTime = now.toISOString();
    const since = sinceIso ? new Date(sinceIso) : null;
    if (!since || Number.isNaN(since.getTime())) return { serverTime, items: [] };
    // No máximo 3 dias para trás: celular desligado muito tempo não recebe uma enxurrada de avisos velhos.
    const from = new Date(Math.max(since.getTime(), now.getTime() - 3 * 86_400_000));
    const [ncs, extras, day, breath] = await Promise.all([
      this.prisma.nonConformity.findMany({
        where: { createdAt: { gt: from }, severity: { in: ['CRITICAL', 'HIGH'] }, status: { in: ACTIVE_NC_STATUSES } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, severity: true, createdAt: true, reportCategory: true, item: { select: { text: true } }, answer: { select: { itemText: true } }, vehicle: { select: { plate: true, prefix: true, status: true } } },
      }),
      this.prisma.extraShift.findMany({
        where: { status: 'PENDENTE', createdAt: { gt: from } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, createdAt: true, reason: true, authorizerName: true, driver: { select: { name: true } } },
      }),
      this.today.today(now),
      this.prisma.breathTest.findMany({
        where: { createdAt: { gt: from }, status: { in: ['ACIMA', 'NAO_REALIZADO'] }, decision: null },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, createdAt: true, driver: { select: { name: true } } },
      }),
    ]);
    const items = managerAlerts({
      ncs: ncs.map((nc) => ({
        id: nc.id,
        severity: nc.severity,
        createdAt: nc.createdAt,
        text: ncTitle(nc),
        vehicleLabel: nc.vehicle ? (nc.vehicle.prefix ? `${nc.vehicle.plate} · ${nc.vehicle.prefix}` : nc.vehicle.plate) : 'veículo',
        vehicleBlocked: nc.vehicle?.status === 'BLOQUEADO',
      })),
      extraShifts: extras.map((x) => ({ id: x.id, createdAt: x.createdAt, driverName: x.driver.name, reasonLabel: EXTRA_REASONS[x.reason as keyof typeof EXTRA_REASONS] ?? x.reason, authorizerName: x.authorizerName })),
      forgottenRoutes: day.forgottenRoutes,
      breath: breath.map((b) => ({ id: b.id, createdAt: b.createdAt, driverName: b.driver.name })),
    });
    return { serverTime, items };
  }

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
      // Ausentes hoje pela escala (férias, atestado...), com a sigla e o nome da legenda.
      absences: (day.schedule?.absences ?? []).slice(0, 20),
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

export type ManagerAlert = { id: string; title: string; text: string; at: string };

/** Avisos de gestão a partir dos dados do período (função pura, testável). */
export function managerAlerts(input: {
  ncs: { id: string; severity: string; createdAt: Date; text: string; vehicleLabel: string; vehicleBlocked: boolean }[];
  extraShifts: { id: string; createdAt: Date; driverName: string; reasonLabel: string; authorizerName: string | null }[];
  forgottenRoutes: { id: string; startedAt: string; driver: string; plate: string; place: string }[];
  breath?: { id: string; createdAt: Date; driverName: string }[];
}): ManagerAlert[] {
  const items: ManagerAlert[] = [];
  for (const nc of input.ncs) {
    items.push({
      id: `nc:${nc.id}`,
      title: `${nc.severity === 'CRITICAL' ? 'NC crítica' : 'NC grave'} no ${nc.vehicleLabel}${nc.vehicleBlocked ? ' (bloqueado)' : ''}`,
      text: nc.text,
      at: nc.createdAt.toISOString(),
    });
  }
  for (const x of input.extraShifts) {
    items.push({
      id: `extra:${x.id}`,
      title: `${x.driverName} foi chamado para trabalhar`,
      text: `${x.reasonLabel}${x.authorizerName ? `, liberado por ${x.authorizerName}` : ''}. Confirme ou recuse na aba Painel.`,
      at: x.createdAt.toISOString(),
    });
  }
  for (const r of input.forgottenRoutes) {
    items.push({ id: `rota:${r.id}`, title: `Rota esquecida aberta: ${r.driver}`, text: `${r.plate} ${r.place}, aberta desde ${r.startedAt.slice(8, 10)}/${r.startedAt.slice(5, 7)}.`, at: r.startedAt });
  }
  // Discreto de propósito: o aviso aparece na tela bloqueada do celular, sem o resultado.
  for (const b of input.breath ?? []) {
    items.push({ id: `bafometro:${b.id}`, title: 'Bafômetro: decisão pendente', text: `O registro de ${b.driverName} precisa da sua decisão. Veja no portal, em Bafômetro.`, at: b.createdAt.toISOString() });
  }
  return items;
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

  /** Avisos para o celular do gestor (consulta de hora em hora do app). */
  @Get('alerts')
  alerts(@Query('since') since: string | undefined, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.alerts(since);
  }
}
