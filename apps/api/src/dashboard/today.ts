import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { localDay } from '../route/route-rules';
import { dashboardTimeZone, startOfDayInTimeZone } from './time-zone';
import { readableReason } from '../common/submission-issues';
import { absencesToday, legendItems } from '../assignment/schedule-utils';

const DAY_MS = 86_400_000;

/** Hora local (0–23) de um instante no fuso da empresa. */
export function localHour(date: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(date);
  return Number(h) % 24;
}

/** Minutos desde a meia-noite local. */
function localMinutes(date: Date, timeZone: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(date).split(':').map(Number);
  return (h % 24) * 60 + m;
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Saídas (rotas iniciadas) por hora local, de 0 a 23. */
export function departuresByHour(starts: Date[], timeZone: string): number[] {
  const out = Array.from({ length: 24 }, () => 0);
  for (const s of starts) out[localHour(s, timeZone)]++;
  return out;
}

/**
 * Painel do dia (opção B): os números de agora comparados com ontem no mesmo horário, as saídas por hora, a
 * cobertura da escala por frente e os veículos que pedem atenção.
 */
/** Trecho aberto há mais que isso é rota esquecida (igual à regra do app e da rota). */
const FORGOTTEN_HOURS = 16;

@Injectable()
export class TodayService {
  constructor(private readonly prisma: PrismaService) {}

  async today(now = new Date()) {
    const timeZone = dashboardTimeZone();
    const day = localDay(now, timeZone);
    const start = startOfDayInTimeZone(now, timeZone);
    const yStart = new Date(start.getTime() - DAY_MS);
    const yNow = new Date(now.getTime() - DAY_MS);
    const dayDate = new Date(`${day}T00:00:00Z`);

    const [drivers, assignments, checklists, legs, vehicles, criticalNcs, forgotten, issues, marks] = await Promise.all([
      this.prisma.employee.count({ where: { isActive: true, OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }] } }),
      this.prisma.assignment.findMany({
        where: { day: dayDate, driver: { isActive: true } },
        select: { driverId: true, shiftStart: true, workFront: { select: { name: true } }, destinationName: true },
      }),
      this.prisma.checklist.findMany({ where: { completedAt: { gte: yStart } }, select: { driverId: true, completedAt: true } }),
      this.prisma.routeLeg.findMany({
        where: { OR: [{ endedAt: null }, { startedAt: { gte: yStart } }, { endedAt: { gte: yStart } }] },
        select: { driverId: true, startedAt: true, endedAt: true },
      }),
      this.prisma.vehicle.findMany({ where: { isActive: true, fleet: { isActive: true } }, select: { id: true, plate: true, prefix: true, status: true } }),
      this.prisma.nonConformity.findMany({
        where: { status: { in: ACTIVE_NC_STATUSES }, vehicle: { isActive: true } },
        orderBy: { createdAt: 'desc' },
        select: { vehicleId: true, severity: true, item: { select: { text: true } }, answer: { select: { itemText: true } } },
        take: 200,
      }),
      // Rotas esquecidas: trecho aberto há mais de 16 h (de outro dia).
      this.prisma.routeLeg.findMany({
        where: { endedAt: null, startedAt: { lt: new Date(now.getTime() - FORGOTTEN_HOURS * 60 * 60 * 1000) } },
        orderBy: { startedAt: 'asc' },
        take: 20,
        select: { id: true, startedAt: true, kind: true, originName: true, destinationName: true, driver: { select: { name: true } }, vehicle: { select: { plate: true } } },
      }),
      // Envios do app com problema e alterações feitas pelo motorista (km, rota) nos últimos 7 dias.
      this.prisma.submissionIssue.findMany({
        where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, kind: true, userName: true, vehicleLabel: true, reason: true, accepted: true, createdAt: true },
      }),
      // Ausências marcadas hoje na escala (férias, atestado...).
      this.prisma.scheduleMark.findMany({
        where: { day: dayDate, driver: { isActive: true } },
        orderBy: { driver: { name: 'asc' } },
        select: { tenantId: true, code: true, driverId: true, driver: { select: { name: true, jobTitle: true, user: { select: { role: { select: { name: true } } } } } } },
      }),
    ]);
    // Nome de cada sigla pela legenda da empresa (a das próprias marcas, já filtradas pela empresa).
    const legend = marks.length ? legendItems((await this.prisma.tenant.findFirst({ where: { id: marks[0].tenantId }, select: { scheduleLegend: true } }))?.scheduleLegend) : [];
    // Até quando cada ausência vai: os dias seguidos com a mesma sigla (até 90 dias à frente).
    const ahead = marks.length
      ? await this.prisma.scheduleMark.findMany({
          where: { day: { gt: dayDate, lte: new Date(dayDate.getTime() + 90 * DAY_MS) }, driverId: { in: marks.map((m) => m.driverId) } },
          select: { driverId: true, day: true, code: true },
        })
      : [];
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const untilBy = absencesToday([...marks.map((m) => ({ driverId: m.driverId, day, code: m.code })), ...ahead.map((m) => ({ driverId: m.driverId, day: iso(m.day), code: m.code }))], day);
    const absences = marks.map((m) => ({ driverId: m.driverId, name: m.driver.name, code: m.code, label: legend.find((i) => i.code === m.code)?.label ?? null, until: untilBy.get(m.driverId)?.until ?? day }));

    const drivenToday = (from: Date, to: Date) => new Set(checklists.filter((c) => c.completedAt && c.completedAt >= from && c.completedAt <= to).map((c) => c.driverId));
    const checkedNow = drivenToday(start, now);
    const checkedYesterday = drivenToday(yStart, yNow);
    const openAt = (t: Date) => legs.filter((l) => l.startedAt <= t && l.startedAt > new Date(t.getTime() - DAY_MS) && (!l.endedAt || l.endedAt > t)).length;
    const startedToday = new Set(legs.filter((l) => l.startedAt >= start).map((l) => l.driverId));

    const usesSchedule = assignments.length > 0;
    const working = assignments;
    const begun = (driverId: string) => checkedNow.has(driverId) || startedToday.has(driverId);
    const nowMin = localMinutes(now, timeZone);
    const notStarted = working.filter((a) => !begun(a.driverId));
    const late = notStarted.filter((a) => a.shiftStart && nowMin - toMin(a.shiftStart) > 30).length;
    // Sem escala no dia, a meta é todo motorista: quem está ausente (férias, atestado...) e não veio sai dela.
    const isDriver = (d: { jobTitle: string | null; user: { role: { name: string } | null } | null }) => d.jobTitle === 'MOTORISTA' || d.user?.role?.name === 'MOTORISTA';
    const awayDrivers = new Set(marks.filter((m) => isDriver(m.driver) && !begun(m.driverId)).map((m) => m.driverId)).size;
    const expectedDrivers = Math.max(0, drivers - awayDrivers);

    const fronts = new Map<string, { scheduled: number; started: number }>();
    for (const a of working) {
      const name = a.workFront?.name ?? a.destinationName ?? 'Sem frente';
      const f = fronts.get(name) ?? { scheduled: 0, started: 0 };
      f.scheduled++;
      if (begun(a.driverId)) f.started++;
      fronts.set(name, f);
    }

    const reasonBy = new Map<string, string>();
    for (const nc of criticalNcs) {
      if (!nc.vehicleId) continue;
      if (!reasonBy.has(nc.vehicleId) || nc.severity === 'CRITICAL') reasonBy.set(nc.vehicleId, nc.answer?.itemText ?? nc.item?.text ?? 'Avaria relatada');
    }
    const byStatus = (s: string) => vehicles.filter((v) => v.status === s).length;
    const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);
    const attention = vehicles
      .filter((v) => v.status !== 'LIBERADO')
      .sort((a, b) => (a.status === 'BLOQUEADO' ? 0 : 1) - (b.status === 'BLOQUEADO' ? 0 : 1))
      .slice(0, 8)
      .map((v) => ({ id: v.id, plate: label(v), status: v.status, reason: reasonBy.get(v.id) ?? (v.status === 'BLOQUEADO' ? 'Bloqueado' : 'Com NC aberta') }));

    return {
      day,
      updatedAt: now.toISOString(),
      hour: localHour(now, timeZone),
      // Com escala, o esperado é quem está escalado mais quem fez checklist fora da escala (chamado para cobrir uma
      // falta): assim o placar nunca passa de 100% (ex.: 12/10).
      checklists: { done: checkedNow.size, expected: usesSchedule ? new Set([...working.map((a) => a.driverId), ...checkedNow]).size : Math.max(expectedDrivers, checkedNow.size), yesterday: checkedYesterday.size },
      inRoute: { now: openAt(now), yesterday: openAt(yNow) },
      notStarted: { count: usesSchedule ? notStarted.length : Math.max(0, expectedDrivers - new Set([...checkedNow, ...startedToday]).size), late, usesSchedule },
      fleet: { total: vehicles.length, released: byStatus('LIBERADO'), attention: byStatus('ATENCAO'), blocked: byStatus('BLOQUEADO'), list: attention },
      forgottenRoutes: forgotten.map((l) => ({
        id: l.id,
        startedAt: l.startedAt.toISOString(),
        driver: l.driver.name,
        plate: l.vehicle.plate,
        place: l.kind === 'IDA' ? `para ${l.destinationName ?? 'destino'}` : `de ${l.originName ?? 'partida'}`,
      })),
      submissionIssues: issues.map((i) => ({ ...i, reason: readableReason(i.reason), createdAt: i.createdAt.toISOString() })),
      departures: departuresByHour(legs.filter((l) => l.startedAt >= start).map((l) => l.startedAt), timeZone),
      schedule: usesSchedule || absences.length
        ? { scheduled: working.length, started: working.filter((a) => begun(a.driverId)).length, fronts: [...fronts].map(([name, f]) => ({ name, ...f })).sort((a, b) => b.scheduled - a.scheduled), absences }
        : null,
    };
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...OPERATION_ROLES)
@Controller('dashboard/today')
export class TodayController {
  constructor(private readonly service: TodayService) {}

  @Get()
  today() {
    return this.service.today();
  }
}
