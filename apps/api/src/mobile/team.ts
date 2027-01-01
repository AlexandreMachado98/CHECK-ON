import { Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { DAMAGE_CATEGORIES, type DamageCategory } from './field-reports';
import { legendItems } from '../assignment/schedule-utils';

/** Quem vê a equipe no app: supervisor, gestor e administrador da empresa. */
const TEAM_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);
const hhmm = (d: Date, timeZone: string) => new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(d);

export type TeamState = 'EM_ROTA' | 'ROTA_CONCLUIDA' | 'CHECKLIST_FEITO' | 'NAO_INICIOU' | 'FOLGA';

/**
 * Situação do motorista hoje: em rota (destino aberto), rota concluída, só fez o checklist, não começou ou de folga
 * (sem escala, num dia em que a empresa usa escala, e sem nenhuma atividade).
 */
export function teamState(input: { openLeg: boolean; legsToday: number; checklistToday: boolean; scheduled: boolean; companyUsesSchedule: boolean }): TeamState {
  if (input.openLeg) return 'EM_ROTA';
  if (input.legsToday > 0) return 'ROTA_CONCLUIDA';
  if (input.checklistToday) return 'CHECKLIST_FEITO';
  if (input.companyUsesSchedule && !input.scheduled) return 'FOLGA';
  return 'NAO_INICIOU';
}

/** Ordem na lista: primeiro quem precisa de atenção (não começou), depois quem está rodando. */
const ORDER: TeamState[] = ['NAO_INICIOU', 'CHECKLIST_FEITO', 'EM_ROTA', 'ROTA_CONCLUIDA', 'FOLGA'];

@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Equipe do dia para o supervisor no app: os motoristas dele (cadastro "supervisor responsável"); sem equipe
   * vinculada, todos os motoristas dos contratos dele. Para cada um: escala, checklist, rota e situação. Mais as NCs
   * abertas dos veículos e as avarias relatadas hoje.
   */
  async today(userId: string, now = new Date()) {
    const timeZone = dashboardTimeZone();
    const day = localDay(now, timeZone);
    const start = startOfDayInTimeZone(now, timeZone);
    // Sem colaborador vinculado (ex.: gestor só do portal): vê todos os motoristas dos contratos dele.
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    const me = account?.employeeId ?? null;

    const driverSelect = { id: true, name: true, matricula: true, avatar: true, phone: true } as const;
    let drivers = me ? await this.prisma.employee.findMany({ where: { isActive: true, supervisorId: me }, orderBy: { name: 'asc' }, select: driverSelect }) : [];
    const scope = drivers.length ? ('MINHA_EQUIPE' as const) : ('CONTRATOS' as const);
    if (!drivers.length) {
      drivers = await this.prisma.employee.findMany({
        where: { isActive: true, ...(me ? { id: { not: me } } : {}), OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }] },
        orderBy: { name: 'asc' },
        take: 300,
        select: driverSelect,
      });
    }
    const ids = drivers.map((d) => d.id);
    const vehicleSel = { select: { plate: true, prefix: true } } as const;
    const [assignments, anyAssignment, checklists, legs, ncs, damages, marks] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { day: new Date(`${day}T00:00:00Z`), driverId: { in: ids } },
        select: { driverId: true, shiftStart: true, shiftEnd: true, destinationName: true, vehicle: vehicleSel },
      }),
      this.prisma.assignment.count({ where: { day: new Date(`${day}T00:00:00Z`) } }),
      this.prisma.checklist.findMany({
        where: { driverId: { in: ids }, completedAt: { gte: start } },
        orderBy: { completedAt: 'desc' },
        select: { driverId: true, completedAt: true, vehicle: vehicleSel },
      }),
      this.prisma.routeLeg.findMany({
        where: { driverId: { in: ids }, OR: [{ endedAt: null }, { startedAt: { gte: start } }] },
        orderBy: { startedAt: 'desc' },
        select: { driverId: true, kind: true, originName: true, destinationName: true, startedAt: true, endedAt: true, vehicle: vehicleSel },
      }),
      this.prisma.nonConformity.findMany({
        where: { status: { in: ACTIVE_NC_STATUSES }, vehicle: { isActive: true } },
        orderBy: [{ createdAt: 'desc' }],
        take: 30,
        select: { id: true, severity: true, status: true, createdAt: true, source: true, reportCategory: true, item: { select: { text: true } }, answer: { select: { itemText: true } }, vehicle: vehicleSel },
      }),
      this.prisma.nonConformity.count({ where: { source: 'RELATO', createdAt: { gte: start } } }),
      // Ausências marcadas na escala hoje (férias, atestado...).
      this.prisma.scheduleMark.findMany({ where: { day: new Date(`${day}T00:00:00Z`), driverId: { in: ids } }, select: { tenantId: true, driverId: true, code: true } }),
    ]);
    const legend = marks.length ? legendItems((await this.prisma.tenant.findFirst({ where: { id: marks[0].tenantId }, select: { scheduleLegend: true } }))?.scheduleLegend) : [];
    const absenceBy = new Map(marks.map((m) => [m.driverId, { code: m.code, label: legend.find((i) => i.code === m.code)?.label ?? null }]));
    const first = <T extends { driverId: string }>(rows: T[]) => {
      const map = new Map<string, T>();
      for (const row of rows) if (!map.has(row.driverId)) map.set(row.driverId, row);
      return map;
    };
    const assignmentBy = first(assignments);
    const checklistBy = first(checklists);
    const legBy = first(legs);
    const legsToday = new Map<string, number>();
    for (const leg of legs) if (leg.startedAt >= start) legsToday.set(leg.driverId, (legsToday.get(leg.driverId) ?? 0) + 1);

    const rows = drivers.map((driver) => {
      const a = assignmentBy.get(driver.id);
      const c = checklistBy.get(driver.id);
      const leg = legBy.get(driver.id);
      const absence = absenceBy.get(driver.id) ?? null;
      const state = teamState({ openLeg: !!leg && !leg.endedAt, legsToday: legsToday.get(driver.id) ?? 0, checklistToday: !!c, scheduled: !!a, companyUsesSchedule: anyAssignment > 0 || !!absence });
      return {
        driver,
        state,
        // Férias, atestado...: fica como FOLGA (apps antigos), com a sigla e o nome da legenda para o app novo.
        absence: state === 'FOLGA' ? absence : null,
        assignment: a ? { vehicle: a.vehicle ? label(a.vehicle) : null, shift: a.shiftStart && a.shiftEnd ? `${a.shiftStart}–${a.shiftEnd}` : null, destination: a.destinationName } : null,
        checklist: c?.completedAt ? { at: hhmm(c.completedAt, timeZone), vehicle: label(c.vehicle) } : null,
        route: leg
          ? {
              open: !leg.endedAt,
              text: leg.kind === 'IDA' ? `Para ${leg.destinationName ?? 'destino'}` : `Volta de ${leg.originName ?? 'destino'}`,
              vehicle: label(leg.vehicle),
              startedAt: hhmm(leg.startedAt, timeZone),
              endedAt: leg.endedAt ? hhmm(leg.endedAt, timeZone) : null,
            }
          : null,
      };
    });
    rows.sort((x, y) => ORDER.indexOf(x.state) - ORDER.indexOf(y.state) || x.driver.name.localeCompare(y.driver.name));
    const count = (s: TeamState) => rows.filter((r) => r.state === s).length;
    const severityRank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    return {
      day,
      scope,
      summary: {
        drivers: rows.length,
        inRoute: count('EM_ROTA'),
        done: count('ROTA_CONCLUIDA'),
        checklistOnly: count('CHECKLIST_FEITO'),
        notStarted: count('NAO_INICIOU'),
        off: count('FOLGA'),
        absent: rows.filter((r) => r.absence).length,
        openNcs: ncs.length,
        damageToday: damages,
      },
      drivers: rows,
      ncs: ncs
        .sort((x, y) => (severityRank[x.severity] ?? 9) - (severityRank[y.severity] ?? 9))
        .slice(0, 15)
        .map((nc) => ({
          id: nc.id,
          severity: nc.severity,
          status: nc.status,
          vehicle: nc.vehicle ? label(nc.vehicle) : '—',
          text: nc.answer?.itemText ?? nc.item?.text ?? `Avaria relatada: ${DAMAGE_CATEGORIES[nc.reportCategory as DamageCategory] ?? 'Avaria'}`,
          since: localDay(nc.createdAt, timeZone),
        })),
    };
  }
}

/** Dia da semana curto (seg, ter...) de um AAAA-MM-DD. */
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export function weekdayOf(day: string): string {
  return WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
}

/** Os 7 dias a partir de [day] (a ficha mostra hoje e a semana que vem). */
export function nextDays(day: string, count = 7): string[] {
  const base = Date.parse(`${day}T00:00:00Z`);
  return Array.from({ length: count }, (_, k) => new Date(base + k * 86_400_000).toISOString().slice(0, 10));
}

@Injectable()
export class TeamDriverService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ficha do motorista para o supervisor no app: contato, escala dos próximos 7 dias, rota aberta e trechos de hoje
   * (com km) e as últimas inspeções (com itens fora do padrão).
   */
  async detail(employeeId: string, now = new Date()) {
    const timeZone = dashboardTimeZone();
    const day = localDay(now, timeZone);
    const start = startOfDayInTimeZone(now, timeZone);
    const driver = await this.prisma.employee.findFirst({
      where: { id: employeeId, isActive: true },
      select: { id: true, name: true, matricula: true, avatar: true, phone: true, jobTitle: true, workScale: true, cnhExpiresAt: true },
    });
    if (!driver) throw new NotFoundException('Colaborador não encontrado.');
    const days = nextDays(day);
    const vehicleSel = { select: { plate: true, prefix: true } } as const;
    const [assignments, legs, checklists, marks] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { driverId: driver.id, day: { gte: new Date(`${days[0]}T00:00:00Z`), lte: new Date(`${days[6]}T00:00:00Z`) } },
        select: { day: true, shiftStart: true, shiftEnd: true, destinationName: true, vehicle: vehicleSel, workFront: { select: { name: true } } },
      }),
      this.prisma.routeLeg.findMany({
        where: { driverId: driver.id, OR: [{ endedAt: null }, { startedAt: { gte: start } }] },
        orderBy: { startedAt: 'asc' },
        take: 20,
        select: { id: true, kind: true, originName: true, destinationName: true, startKm: true, endKm: true, startedAt: true, endedAt: true, vehicle: vehicleSel },
      }),
      this.prisma.checklist.findMany({
        where: { driverId: driver.id, completedAt: { not: null } },
        orderBy: { completedAt: 'desc' },
        take: 5,
        select: { id: true, completedAt: true, templateName: true, vehicle: vehicleSel, _count: { select: { answers: { where: { isCompliant: false } } } } },
      }),
      // Ausências marcadas na escala (férias, atestado...) nos 7 dias.
      this.prisma.scheduleMark.findMany({
        where: { driverId: driver.id, day: { gte: new Date(`${days[0]}T00:00:00Z`), lte: new Date(`${days[6]}T00:00:00Z`) } },
        select: { tenantId: true, day: true, code: true },
      }),
    ]);
    const byDay = new Map(assignments.map((a) => [a.day.toISOString().slice(0, 10), a]));
    const legend = marks.length ? legendItems((await this.prisma.tenant.findFirst({ where: { id: marks[0].tenantId }, select: { scheduleLegend: true } }))?.scheduleLegend) : [];
    const markBy = new Map(marks.map((m) => [m.day.toISOString().slice(0, 10), { code: m.code, label: legend.find((i) => i.code === m.code)?.label ?? null }]));
    return {
      day,
      driver: { ...driver, cnhExpiresAt: driver.cnhExpiresAt?.toISOString().slice(0, 10) ?? null },
      week: days.map((d) => {
        const a = byDay.get(d);
        return {
          day: d,
          weekday: weekdayOf(d),
          off: !a,
          // Dia de folga com ausência marcada: a sigla e o nome da legenda ("FER · Férias").
          absence: a ? null : (markBy.get(d) ?? null),
          shift: a?.shiftStart && a.shiftEnd ? `${a.shiftStart}–${a.shiftEnd}` : null,
          vehicle: a?.vehicle ? label(a.vehicle) : null,
          front: a?.workFront?.name ?? null,
          destination: a?.destinationName ?? null,
        };
      }),
      legs: legs.map((l) => ({
        id: l.id,
        open: !l.endedAt,
        text: l.kind === 'IDA' ? `Para ${l.destinationName ?? 'destino'}` : `Volta de ${l.originName ?? 'destino'}`,
        vehicle: label(l.vehicle),
        startedAt: hhmm(l.startedAt, timeZone),
        startedDay: localDay(l.startedAt, timeZone),
        endedAt: l.endedAt ? hhmm(l.endedAt, timeZone) : null,
        startKm: l.startKm,
        endKm: l.endKm,
        kmDriven: l.endKm != null && l.endKm >= l.startKm ? l.endKm - l.startKm : null,
      })),
      inspections: checklists.map((c) => ({
        id: c.id,
        day: c.completedAt ? localDay(c.completedAt, timeZone) : null,
        at: c.completedAt ? hhmm(c.completedAt, timeZone) : null,
        vehicle: label(c.vehicle),
        template: c.templateName,
        problems: c._count.answers,
      })),
    };
  }
}

/** Equipe do dia no app (supervisor, gestor e administrador). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('mobile/team')
export class TeamController {
  constructor(private readonly service: TeamService) {}

  @Get()
  @Roles(...TEAM_ROLES)
  today(@Req() req: Request) {
    return this.service.today((req.user as { id: string }).id);
  }
}

/** Ficha de um motorista da equipe (supervisor, gestor, administrador e TST). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('mobile/team')
export class TeamDriverController {
  constructor(private readonly service: TeamDriverService) {}

  @Get('driver/:id')
  @Roles(...TEAM_ROLES)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }
}
