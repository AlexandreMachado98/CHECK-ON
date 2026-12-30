import { Controller, Get, Injectable, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);
const STATUS_ORDER: Record<string, number> = { BLOQUEADO: 0, ATENCAO: 1, LIBERADO: 2 };

@Injectable()
export class ManagerFleetService {
  constructor(private readonly prisma: PrismaService) {}

  private hhmm(d: Date, timeZone: string) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(d);
  }

  /** Frota para o gestor: situação, km, NCs abertas, quem está rodando agora e a última inspeção de cada veículo. */
  async fleet() {
    const timeZone = dashboardTimeZone();
    const vehicles = await this.prisma.vehicle.findMany({
      where: { isActive: true, fleet: { isActive: true } },
      select: { id: true, plate: true, prefix: true, brand: true, model: true, status: true, mileage: true, fleet: { select: { name: true } } },
      take: 500,
    });
    const ids = vehicles.map((v) => v.id);
    const [ncs, open, last] = await Promise.all([
      this.prisma.nonConformity.groupBy({ by: ['vehicleId', 'severity'], where: { vehicleId: { in: ids }, status: { in: ACTIVE_NC_STATUSES } }, _count: { _all: true } }),
      this.prisma.routeLeg.findMany({ where: { vehicleId: { in: ids }, endedAt: null }, orderBy: { startedAt: 'desc' }, select: { vehicleId: true, startedAt: true, driver: { select: { name: true } } } }),
      this.prisma.checklist.findMany({ where: { vehicleId: { in: ids }, completedAt: { not: null } }, orderBy: { completedAt: 'desc' }, distinct: ['vehicleId'], select: { vehicleId: true, completedAt: true, driver: { select: { name: true } } } }),
    ]);
    const ncBy = new Map<string, { total: number; critical: number }>();
    for (const row of ncs) {
      if (!row.vehicleId) continue;
      const cur = ncBy.get(row.vehicleId) ?? { total: 0, critical: 0 };
      cur.total += row._count._all;
      if (row.severity === 'CRITICAL') cur.critical += row._count._all;
      ncBy.set(row.vehicleId, cur);
    }
    const openBy = new Map<string, (typeof open)[number]>();
    for (const leg of open) if (!openBy.has(leg.vehicleId)) openBy.set(leg.vehicleId, leg);
    const lastBy = new Map(last.map((c) => [c.vehicleId, c]));
    const items = vehicles.map((v) => {
      const leg = openBy.get(v.id);
      const check = lastBy.get(v.id);
      return {
        id: v.id,
        label: label(v),
        model: [v.brand, v.model].filter(Boolean).join(' ') || null,
        fleet: v.fleet.name,
        status: v.status,
        mileage: v.mileage,
        ncs: ncBy.get(v.id) ?? { total: 0, critical: 0 },
        inUseBy: leg ? { driver: leg.driver.name, since: this.hhmm(leg.startedAt, timeZone), day: localDay(leg.startedAt, timeZone) } : null,
        lastInspection: check?.completedAt ? { day: localDay(check.completedAt, timeZone), driver: check.driver?.name ?? null } : null,
      };
    });
    items.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || b.ncs.critical - a.ncs.critical || a.label.localeCompare(b.label));
    return { items };
  }

  /** Movimento de hoje: todos os trechos de rota (com km) e todas as inspeções (com itens fora do padrão). */
  async today(now = new Date()) {
    const timeZone = dashboardTimeZone();
    const start = startOfDayInTimeZone(now, timeZone);
    const vehicleSel = { select: { plate: true, prefix: true } } as const;
    const [legs, checklists] = await Promise.all([
      this.prisma.routeLeg.findMany({
        where: { OR: [{ startedAt: { gte: start } }, { endedAt: null }] },
        orderBy: { startedAt: 'desc' },
        take: 300,
        select: { id: true, kind: true, originName: true, destinationName: true, startKm: true, endKm: true, startedAt: true, endedAt: true, vehicle: vehicleSel, driver: { select: { id: true, name: true } } },
      }),
      this.prisma.checklist.findMany({
        where: { completedAt: { gte: start } },
        orderBy: { completedAt: 'desc' },
        take: 300,
        select: { id: true, completedAt: true, templateName: true, vehicle: vehicleSel, driver: { select: { id: true, name: true } }, _count: { select: { answers: { where: { isCompliant: false } } } } },
      }),
    ]);
    const trips = legs.map((l) => ({
      id: l.id,
      driverId: l.driver.id,
      driver: l.driver.name,
      vehicle: label(l.vehicle),
      text: l.kind === 'IDA' ? `Para ${l.destinationName ?? 'destino'}` : `Volta de ${l.originName ?? 'destino'}`,
      open: !l.endedAt,
      startedAt: this.hhmm(l.startedAt, timeZone),
      startedDay: localDay(l.startedAt, timeZone),
      endedAt: l.endedAt ? this.hhmm(l.endedAt, timeZone) : null,
      kmDriven: l.endKm != null && l.endKm >= l.startKm ? l.endKm - l.startKm : null,
    }));
    trips.sort((a, b) => Number(b.open) - Number(a.open));
    return {
      day: localDay(now, timeZone),
      kmDriven: trips.reduce((sum, t) => sum + (t.kmDriven ?? 0), 0),
      trips,
      inspections: checklists.map((c) => ({
        id: c.id,
        driverId: c.driver?.id ?? null,
        driver: c.driver?.name ?? '—',
        vehicle: label(c.vehicle),
        at: c.completedAt ? this.hhmm(c.completedAt, timeZone) : null,
        template: c.templateName,
        problems: c._count.answers,
      })),
    };
  }
}

/** Frota e movimento do dia no app (supervisor, gestor, administrador e TST). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerFleetController {
  constructor(private readonly service: ManagerFleetService) {}

  @Get('frota')
  fleet(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.fleet();
  }

  @Get('dia')
  today(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.today();
  }
}
