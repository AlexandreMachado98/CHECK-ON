import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RouteService } from '../route/route.service';
import { VehicleService } from '../vehicle/vehicle.service';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
/** Corrigir km (de trecho ou do veículo): só gestor e administrador, como no portal. */
const PANEL_MANAGERS = ['ADMIN_EMPRESA', 'GESTOR'];
/** Linhas no celular: as mais recentes primeiro. */
export const MAX_APP_ROUTE_ROWS = 300;

/** Período do histórico de rotas no app: 1, 7, 30 ou 90 dias (o resto vira 7). */
export function routeDays(raw: unknown): 1 | 7 | 30 | 90 {
  const n = Number(raw);
  return n === 1 || n === 30 || n === 90 ? n : 7;
}

export function routeStatus(raw: unknown): 'ALL' | 'OPEN' | 'DONE' {
  return raw === 'OPEN' || raw === 'DONE' ? raw : 'ALL';
}

/** Data inicial (AAAA-MM-DD) do período que termina hoje. */
export function periodFrom(days: number, today: string): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

export class FixLegKmDto {
  @IsInt({ message: 'Km de saída inválido.' })
  @Min(0)
  @Max(9_999_999)
  startKm: number;

  @IsInt({ message: 'Km de chegada inválido.' })
  @Min(0)
  @Max(9_999_999)
  endKm: number;

  @IsString()
  @MaxLength(300)
  note: string;
}

export class FixMileageDto {
  @IsInt({ message: 'Informe o km (número inteiro).' })
  @Min(0)
  @Max(9_999_999)
  km: number;

  @IsString()
  @MaxLength(300)
  note: string;
}

type ReportRow = {
  id: string; tripId: string; day: string; startedAt: Date; endedAt: Date | null; startKm: number; endKm: number | null;
  kmDriven: number | null; status: 'OPEN' | 'DONE'; routeLabel: string; originName: string | null; destinationName: string | null; editedByName: string | null; editNote: string | null;
  vehicle: { id: string; plate: string; prefix: string | null }; workFront: { name: string } | null; driver: { id: string; name: string };
  checklist: { done: boolean };
};

@Injectable()
export class ManagerRoutesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly routes: RouteService,
    private readonly vehicles: VehicleService,
  ) {}

  /** Trechos de rota do período (os mais recentes primeiro), com o total de km e quem rodou mais. */
  async history(days: number, status: 'ALL' | 'OPEN' | 'DONE', today: string) {
    const report = (await this.routes.report({ from: periodFrom(days, today), to: today, status } as never)) as unknown as {
      truncated: boolean;
      rows: ReportRow[];
    };
    const rows = [...report.rows].reverse();
    const totalKm = rows.reduce((sum, r) => sum + (r.kmDriven ?? 0), 0);
    const byDriver = new Map<string, { name: string; km: number; legs: number }>();
    for (const r of rows) {
      const d = byDriver.get(r.driver.id) ?? { name: r.driver.name, km: 0, legs: 0 };
      d.km += r.kmDriven ?? 0;
      d.legs += 1;
      byDriver.set(r.driver.id, d);
    }
    return {
      days,
      truncated: report.truncated || rows.length > MAX_APP_ROUTE_ROWS,
      totalKm,
      legs: rows.length,
      open: rows.filter((r) => r.status === 'OPEN').length,
      drivers: [...byDriver.values()].sort((a, b) => b.km - a.km).slice(0, 10),
      rows: rows.slice(0, MAX_APP_ROUTE_ROWS).map((r) => ({
        id: r.id,
        tripId: r.tripId,
        day: r.day,
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        startKm: r.startKm,
        endKm: r.endKm,
        kmDriven: r.kmDriven,
        status: r.status,
        route: r.routeLabel,
        originName: r.originName,
        destinationName: r.destinationName,
        vehicle: r.vehicle.prefix ? `${r.vehicle.plate} · ${r.vehicle.prefix}` : r.vehicle.plate,
        driver: r.driver.name,
        workFront: r.workFront?.name ?? null,
        checklist: r.checklist.done,
        edited: r.editedByName ? `${r.editedByName}${r.editNote ? `: ${r.editNote}` : ''}` : null,
      })),
    };
  }

  /** Corrige o km de saída e de chegada de um trecho já encerrado (mantém horários, veículo e frente). */
  async fixLegKm(id: string, dto: FixLegKmDto, userId: string) {
    const leg = await this.prisma.routeLeg.findFirst({ where: { id }, select: { startedAt: true, endedAt: true } });
    if (!leg) throw new NotFoundException('Trecho não encontrado.');
    if (!leg.endedAt) throw new BadRequestException('Esta rota ainda está aberta: use "Fechar rota".');
    await this.routes.managerEdit(id, { startKm: dto.startKm, endKm: dto.endKm, startedAt: leg.startedAt.toISOString(), endedAt: leg.endedAt.toISOString(), note: dto.note } as never, userId);
    return { ok: true };
  }

  /** Corrige o km (hodômetro) do veículo, com motivo (a mesma regra do portal). */
  async fixMileage(id: string, dto: FixMileageDto, userId: string) {
    const v = await this.vehicles.correctMileage(id, dto as never, userId);
    return { ok: true, mileage: v.mileage };
  }
}

/** Histórico de rotas e correções de km pelo app (supervisor, gestor, administrador e TST veem; gestor e administrador corrigem). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerRoutesController {
  constructor(private readonly service: ManagerRoutesService) {}

  @Get('rotas')
  history(@Query('dias') dias: string | undefined, @Query('situacao') situacao: string | undefined, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    const today = localDay(new Date(), dashboardTimeZone());
    return this.service.history(routeDays(dias), routeStatus(situacao), today);
  }

  @Put('rotas/:id/km')
  @Roles(...PANEL_MANAGERS)
  fixLegKm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FixLegKmDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.fixLegKm(id, dto, (req.user as { id: string }).id);
  }

  @Put('veiculos/:id/km')
  @Roles(...PANEL_MANAGERS)
  fixMileage(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FixMileageDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.fixMileage(id, dto, (req.user as { id: string }).id);
  }
}
