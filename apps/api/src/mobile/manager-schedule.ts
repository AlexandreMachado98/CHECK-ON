import { Body, Controller, Get, Injectable, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AssignmentService, SaveAssignmentDto, ScheduleMarkDto, daySiglas, legendItems } from '../assignment/assignment';
import { assertManagerSession } from './manager-panel';
import { nextDays, weekdayOf } from './team';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';
import { checkSchedule, scaleRhythmIssues, sundayStreakIssues, type Issue } from '../assignment/labor-rules';

/** Quem edita a escala pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];

export class ScheduleWeekQuery {
  /** Primeiro dia (AAAA-MM-DD); sem ele, hoje. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida. Use AAAA-MM-DD.' })
  start?: string;
}

const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

@Injectable()
export class ManagerScheduleService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Escala da equipe em 7 dias a partir de [start]: os motoristas dele (supervisor responsável) ou, sem equipe,
   * os dos contratos. Mais os veículos e as frentes ativos para editar um dia.
   */
  async week(userId: string, start?: string) {
    const first = start ?? localDay(new Date(), dashboardTimeZone());
    const days = nextDays(first);
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    const me = account?.employeeId ?? null;
    const select = { id: true, name: true, matricula: true, avatar: true, workScale: true } as const;
    let drivers = me ? await this.prisma.employee.findMany({ where: { isActive: true, supervisorId: me }, orderBy: { name: 'asc' }, select }) : [];
    const scope = drivers.length ? 'MINHA_EQUIPE' : 'CONTRATOS';
    if (!drivers.length) {
      drivers = await this.prisma.employee.findMany({
        where: { isActive: true, ...(me ? { id: { not: me } } : {}), OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }, { isRelief: true }] },
        orderBy: { name: 'asc' },
        take: 300,
        select,
      });
    }
    const [rows, vehicles, fronts, tenant] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { driverId: { in: drivers.map((d) => d.id) }, day: { gte: new Date(`${days[0]}T00:00:00Z`), lte: new Date(`${days[6]}T00:00:00Z`) } },
        select: { driverId: true, day: true, code: true, shiftStart: true, shiftEnd: true, vehicleId: true, workFrontId: true, destinationName: true, riskNote: true, vehicle: { select: { plate: true, prefix: true } }, workFront: { select: { name: true } } },
      }),
      this.prisma.vehicle.findMany({ where: { isActive: true, fleet: { isActive: true } }, orderBy: { plate: 'asc' }, select: { id: true, plate: true, prefix: true, fleet: { select: { unitId: true } } } }),
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } }),
      this.prisma.user.findFirst({ where: { id: userId }, select: { tenant: { select: { scheduleLegend: true } } } }),
    ]);
    // Siglas como no portal (turno, sigla da empresa, ausência ou folga, com as escolhidas na legenda).
    const siglas = await daySiglas(this.prisma, tenant?.tenant?.scheduleLegend, drivers.map((d) => d.id), days);
    const cell = new Map(rows.map((r) => [`${r.driverId}|${r.day.toISOString().slice(0, 10)}`, r]));
    const alertsOf = await this.alerts(drivers, days[0], days[6]);
    return {
      scope,
      days: days.map((d) => ({ day: d, weekday: weekdayOf(d) })),
      drivers: drivers.map((d) => ({
        driver: d,
        alerts: alertsOf.get(d.id) ?? [],
        days: days.map((day) => {
          const r = cell.get(`${d.id}|${day}`);
          return r
            ? { day, off: false, start: r.shiftStart, end: r.shiftEnd, vehicleId: r.vehicleId, vehicle: r.vehicle ? label(r.vehicle) : null, workFrontId: r.workFrontId, front: r.workFront?.name ?? null, destination: r.destinationName, risk: !!r.riskNote, ...siglas.work(day, r) }
            : { day, off: true, ...siglas.off(d.id, day) };
        }),
      })),
      vehicles: vehicles.map((v) => ({ id: v.id, label: label(v), unitId: v.fleet.unitId })),
      fronts,
      // Siglas de ausência da legenda (férias, atestado...), para marcar o dia pelo app.
      absences: legendItems(tenant?.tenant?.scheduleLegend).filter((i) => i.kind === 'AUSENCIA').map((i) => ({ code: i.code, label: i.label })),
    };
  }

  /**
   * Alertas da semana de cada motorista, os mesmos do portal: problemas da lei (jornada, descanso, folgas),
   * ritmo fora da escala cadastrada e muitos domingos seguidos sem folga. Olha 8 semanas para trás.
   */
  private async alerts(drivers: { id: string; workScale: string | null }[], first: string, last: string) {
    const out = new Map<string, { code: string; severity: string; message: string }[]>();
    if (!drivers.length) return out;
    const back = new Date(Date.parse(`${first}T00:00:00Z`) - 56 * 86_400_000);
    const rows = await this.prisma.assignment.findMany({
      where: { driverId: { in: drivers.map((d) => d.id) }, day: { gte: back, lte: new Date(`${last}T00:00:00Z`) } },
      select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true },
    });
    for (const d of drivers) {
      const mine = rows
        .filter((r) => r.driverId === d.id)
        .map((r) => ({ day: r.day.toISOString().slice(0, 10), start: r.shiftStart, end: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd }))
        .sort((a, b) => (a.day < b.day ? -1 : 1));
      if (!mine.some((e) => e.day >= first)) continue;
      const inWeek = mine.filter((e) => e.day >= first);
      const before = mine.filter((e) => e.day < first);
      const issues: Issue[] = [
        // Da lei: só os graves (ERRO) da semana, para não encher a tela.
        ...checkSchedule(inWeek, first, last, before).filter((i) => i.severity === 'ERRO'),
        ...scaleRhythmIssues(d.workScale, inWeek.map((e) => e.day), first, last, before.slice(-14).map((e) => e.day)),
        ...sundayStreakIssues(mine.map((e) => e.day), first, last),
      ];
      const seen = new Set<string>();
      const list = issues.filter((i) => !seen.has(i.message) && seen.add(i.message)).map((i) => ({ code: i.code, severity: i.severity, message: i.message }));
      if (list.length) out.set(d.id, list);
    }
    return out;
  }
}

/** Escala pelo app (supervisor, gestor, administrador e TST): ver a semana da equipe e mudar um dia. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao/escala')
export class ManagerScheduleController {
  constructor(
    private readonly service: ManagerScheduleService,
    private readonly assignments: AssignmentService,
  ) {}

  @Get()
  week(@Query() query: ScheduleWeekQuery, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.week((req.user as { id: string }).id, query.start);
  }

  /**
   * Grava um dia (as mesmas regras do portal, com a conferência da lei: fora dela só com o risco assumido).
   * Sem turno, veículo, frente nem destino, o dia vira folga.
   */
  @Put()
  save(@Body() dto: SaveAssignmentDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.assignments.save(dto, (req.user as { id: string }).id);
  }

  /**
   * Marca uma ausência da legenda (férias, atestado...) nos dias do colaborador, ou tira a marca (code vazio): as
   * mesmas regras do portal. Com dias de trabalho no período, só troca com replaceWork (senão, 409 HAS_WORK).
   */
  @Put('marca')
  mark(@Body() dto: ScheduleMarkDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.assignments.mark(dto, (req.user as { id: string }).id);
  }
}
