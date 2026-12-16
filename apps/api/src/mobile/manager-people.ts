import { Controller, Get, Injectable, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ROLE_LABELS } from '../role/role-definitions';
import { jobTitleLabel } from '../driving/driving.service';
import { fuelConsumption } from './field-reports';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

/** Situação da CNH: vencida, vence em até 30 dias, em dia ou sem data (função pura, testável). */
export function cnhState(expiresAt: string | null, today: string): 'VENCIDA' | 'VENCE_EM_BREVE' | 'EM_DIA' | 'SEM_DATA' {
  if (!expiresAt) return 'SEM_DATA';
  if (expiresAt < today) return 'VENCIDA';
  const days = Math.round((Date.parse(`${expiresAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= 30 ? 'VENCE_EM_BREVE' : 'EM_DIA';
}

/** Km por veículo no período (função pura, testável): soma dos trechos fechados, viagens e motoristas. */
export function vehicleKm(legs: { vehicleId: string; driverName: string; startKm: number; endKm: number | null }[]) {
  const by = new Map<string, { km: number; trips: number; drivers: Set<string> }>();
  for (const l of legs) {
    const cur = by.get(l.vehicleId) ?? { km: 0, trips: 0, drivers: new Set<string>() };
    cur.km += l.endKm != null && l.endKm >= l.startKm ? l.endKm - l.startKm : 0;
    cur.trips += 1;
    cur.drivers.add(l.driverName);
    by.set(l.vehicleId, cur);
  }
  return by;
}

@Injectable()
export class ManagerPeopleService {
  constructor(private readonly prisma: PrismaService) {}

  /** Colaboradores ativos: função, telefone, CNH e o acesso (perfil) de cada um. */
  async people(now = new Date()) {
    const today = localDay(now, dashboardTimeZone());
    const rows = await this.prisma.employee.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      take: 500,
      select: { id: true, name: true, matricula: true, avatar: true, phone: true, jobTitle: true, workScale: true, isRelief: true, cnhCategory: true, cnhExpiresAt: true, user: { select: { id: true, isActive: true, role: { select: { name: true } } } } },
    });
    return {
      items: rows.map((e) => {
        const cnh = e.cnhExpiresAt ? e.cnhExpiresAt.toISOString().slice(0, 10) : null;
        return {
          id: e.id,
          name: e.name,
          matricula: e.matricula,
          avatar: e.avatar,
          phone: e.phone,
          jobTitle: jobTitleLabel(e.jobTitle),
          workScale: e.workScale,
          relief: e.isRelief,
          cnh: { category: e.cnhCategory, expiresAt: cnh, state: cnhState(cnh, today) },
          access: e.user ? { userId: e.user.id, role: ROLE_LABELS[e.user.role.name] ?? e.user.role.name, active: e.user.isActive } : null,
        };
      }),
    };
  }

  /** Km por veículo nos últimos [days] dias, com viagens, motoristas, litros e consumo. */
  async vehicleKm(days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * 86_400_000);
    const [vehicles, legs, fuel] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { isActive: true }, select: { id: true, plate: true, prefix: true, mileage: true } }),
      this.prisma.routeLeg.findMany({ where: { startedAt: { gte: since } }, select: { vehicleId: true, startKm: true, endKm: true, driver: { select: { name: true } } } }),
      this.prisma.fuelRecord.findMany({
        where: { filledAt: { gte: new Date(since.getTime() - 60 * 86_400_000) } },
        orderBy: { filledAt: 'asc' },
        select: { id: true, vehicleId: true, odometerKm: true, liters: true, totalCost: true, fullTank: true, filledAt: true },
      }),
    ]);
    const km = vehicleKm(legs.map((l) => ({ vehicleId: l.vehicleId, driverName: l.driver.name, startKm: l.startKm, endKm: l.endKm })));
    const consumption = fuelConsumption(fuel as never);
    const items = vehicles
      .map((v) => {
        const k = km.get(v.id);
        const mine = fuel.filter((f) => f.vehicleId === v.id && f.filledAt >= since);
        let measuredKm = 0;
        let measuredLiters = 0;
        for (const f of mine) {
          const c = consumption.get(f.id);
          if (c) {
            measuredKm += c.kmDriven;
            measuredLiters += c.kmDriven / c.kmPerLiter;
          }
        }
        return {
          id: v.id,
          label: label(v),
          mileage: v.mileage,
          kmDriven: k?.km ?? 0,
          trips: k?.trips ?? 0,
          drivers: k ? [...k.drivers].sort() : [],
          liters: Math.round(mine.reduce((s, f) => s + f.liters, 0) * 10) / 10,
          fuelCost: Math.round(mine.reduce((s, f) => s + (f.totalCost ?? 0), 0) * 100) / 100,
          kmPerLiter: measuredLiters > 0 ? Math.round((measuredKm / measuredLiters) * 10) / 10 : null,
        };
      })
      .sort((a, b) => b.kmDriven - a.kmDriven || a.label.localeCompare(b.label));
    return { days, totalKm: items.reduce((s, i) => s + i.kmDriven, 0), items };
  }
}

/** Colaboradores e km por veículo no app (supervisor, gestor, administrador e TST). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerPeopleController {
  constructor(private readonly service: ManagerPeopleService) {}

  @Get('colaboradores')
  people(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.people();
  }

  @Get('km-veiculos')
  vehicleKm(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    const d = Number((req.query as { dias?: string }).dias);
    return this.service.vehicleKm([7, 30, 90].includes(d) ? d : 30);
  }
}
