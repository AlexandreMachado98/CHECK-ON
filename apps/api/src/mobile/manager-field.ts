import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AssignmentService, SchedulePublicationDto, SnapshotsQuery } from '../assignment/assignment';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { CreateMaintenanceRecordDto } from '../maintenance/dto/maintenance-record.dto';
import { RouteService } from '../route/route.service';
import { ManagerEditLegDto } from '../route/route.dto';
import { assertManagerSession } from './manager-panel';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
/** Registrar manutenção e corrigir trecho de rota: só gestor e administrador (como no portal). */
const PANEL_MANAGERS = ['ADMIN_EMPRESA', 'GESTOR'];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CoverQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida. Use AAAA-MM-DD.' })
  dia: string;

  @IsOptional()
  @Matches(TIME, { message: 'Horário inválido. Use HH:MM.' })
  inicio?: string;

  @IsOptional()
  @Matches(TIME, { message: 'Horário inválido. Use HH:MM.' })
  fim?: string;
}

const userIdOf = (req: Request) => (req.user as { id: string }).id;
const session = (req: Request) => assertManagerSession(req.user as { channel?: string | null });

/**
 * Ações de campo do gestor pelo app (as mesmas regras do portal): lançar a escala do mês no app dos colaboradores,
 * cobrir falta (quem pode cobrir um dia, com a conferência da lei), registrar manutenção feita e corrigir um trecho
 * de rota inteiro (horários, km, veículo, destino).
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerFieldController {
  constructor(
    private readonly assignments: AssignmentService,
    private readonly maintenance: MaintenanceService,
    private readonly routes: RouteService,
  ) {}

  @Get('escala/publicacao')
  publication(@Query() query: SnapshotsQuery, @Req() req: Request) {
    session(req);
    return this.assignments.publication(query.month);
  }

  @Put('escala/publicacao')
  setPublication(@Body() dto: SchedulePublicationDto, @Req() req: Request) {
    session(req);
    return this.assignments.setPublication(dto, userIdOf(req));
  }

  /** Quem pode cobrir o dia: de folga e dentro da lei primeiro; o dia é gravado pela escala (PUT escala). */
  @Get('cobrir')
  async cover(@Query() query: CoverQuery, @Req() req: Request) {
    session(req);
    const list = (await this.assignments.candidates(query.dia, query.inicio ?? null, query.fim ?? null)) as unknown as { candidates?: unknown[] } | unknown[];
    return Array.isArray(list) ? { candidates: list.slice(0, 150) } : { ...list, candidates: (list.candidates ?? []).slice(0, 150) };
  }

  @Post('manutencao/registro')
  @Roles(...PANEL_MANAGERS)
  maintenanceRecord(@Body() dto: CreateMaintenanceRecordDto, @Req() req: Request) {
    session(req);
    return this.maintenance.createRecord(dto, { id: userIdOf(req) });
  }

  @Put('rotas/:id')
  @Roles(...PANEL_MANAGERS)
  async editLeg(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManagerEditLegDto, @Req() req: Request) {
    session(req);
    await this.routes.managerEdit(id, dto, userIdOf(req));
    return { ok: true };
  }
}
