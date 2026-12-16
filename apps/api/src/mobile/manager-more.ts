import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IsDateString, IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { SuggestionService } from '../suggestion/suggestion.service';
import { HandleSuggestionDto } from '../suggestion/suggestion.dto';
import { RouteService } from '../route/route.service';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
/** Responder sugestão e fechar rota esquecida: só gestor e administrador (como no portal). */
const PANEL_MANAGERS = ['ADMIN_EMPRESA', 'GESTOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

export class CloseLegDto {
  @IsInt({ message: 'Km de chegada inválido.' })
  @Min(0)
  @Max(9_999_999)
  endKm: number;

  @IsDateString({}, { message: 'Hora de chegada inválida.' })
  endedAt: string;

  @IsString()
  @MaxLength(300)
  note: string;
}

@Injectable()
export class ManagerMoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly maintenance: MaintenanceService,
    private readonly suggestions: SuggestionService,
    private readonly routes: RouteService,
  ) {}

  /** Manutenção: os veículos que pedem atenção (vencida, próxima, sem km) primeiro, com os planos de cada um. */
  async maintenanceOverview() {
    const data = await this.maintenance.overview();
    return {
      summary: data.summary,
      vehicles: data.vehicles
        .filter((v) => v.state !== 'SEM_PLANO')
        .map((v) => ({
          id: v.id,
          label: label(v),
          mileage: (v as { mileage?: number }).mileage ?? 0,
          state: v.state,
          plans: v.plans.map((p) => ({ id: (p as { planId?: string }).planId ?? null, name: p.planName, state: p.state, remainingKm: p.remainingKm, dueKm: p.dueKm, remainingDays: p.remainingDays })),
        })),
    };
  }

  /** Sugestões dos passageiros (90 dias): as sem resposta primeiro (a mesma ordem do portal). */
  async suggestionList() {
    const timeZone = dashboardTimeZone();
    const data = await this.suggestions.list({ days: '90' });
    return {
      counts: data.counts,
      items: data.items.slice(0, 100).map((s) => {
        const row = s as unknown as {
          id: string; protocol: string; categoryLabel: string; text: string; status: string; priority: string | null; dueDate: Date | null;
          response: string | null; rating: number | null; createdAt: Date; vehicle: { plate: string; prefix: string | null } | null; unit: { name: string } | null;
        };
        return {
          id: row.id,
          protocol: row.protocol,
          category: row.categoryLabel,
          text: row.text,
          status: row.status,
          priority: row.priority,
          dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
          response: row.response,
          rating: row.rating,
          day: localDay(row.createdAt, timeZone),
          vehicle: row.vehicle ? label(row.vehicle) : null,
          unit: row.unit?.name ?? null,
        };
      }),
    };
  }

  /** Fecha uma rota esquecida aberta: o km e a hora de chegada, com o motivo (o mesmo registro de correção do portal). */
  async closeLeg(id: string, dto: CloseLegDto, userId: string) {
    const leg = await this.prisma.routeLeg.findFirst({ where: { id }, select: { id: true, startKm: true, startedAt: true, endedAt: true } });
    if (!leg) throw new NotFoundException('Trecho não encontrado.');
    if (leg.endedAt) throw new BadRequestException('Esta rota já foi encerrada.');
    return this.routes.managerEdit(id, { startKm: leg.startKm, startedAt: leg.startedAt.toISOString(), endKm: dto.endKm, endedAt: dto.endedAt, note: dto.note } as never, userId);
  }
}

/** Manutenção, sugestões dos passageiros e fechar rota esquecida pelo app. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerMoreController {
  constructor(
    private readonly service: ManagerMoreService,
    private readonly suggestions: SuggestionService,
  ) {}

  @Get('manutencao')
  maintenance(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.maintenanceOverview();
  }

  @Get('sugestoes')
  suggestionList(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.suggestionList();
  }

  @Patch('sugestoes/:id')
  @Roles(...PANEL_MANAGERS)
  async handle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HandleSuggestionDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    await this.suggestions.handle(id, dto, { id: (req.user as { id: string }).id });
    return { ok: true };
  }

  @Put('rotas/:id/fechar')
  @Roles(...PANEL_MANAGERS)
  async closeLeg(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseLegDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    await this.service.closeLeg(id, dto, (req.user as { id: string }).id);
    return { ok: true };
  }
}
