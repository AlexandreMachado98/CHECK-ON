import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, HttpCode, HttpStatus, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';
import { ReportQueryDto } from '../dashboard/report-period';
import { ManagerEditLegDto, MergeTripsDto, RouteLegDto, RouteReportQueryDto, SyncRouteLegsDto } from './route.dto';
import { RouteService, type RouteUser } from './route.service';

/** Perfis que registram rota em campo (app). */
const DRIVER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA'];

const userOf = (req: Request) => req.user as RouteUser;

/** Rota: o motorista registra o km de saída e de chegada de cada trecho; o gestor tira o relatório de km rodados. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('routes')
export class RouteController {
  constructor(private readonly service: RouteService) {}

  /** Grava um trecho (abre ao sair, fecha ao chegar). 201 ao criar; 200 se já estava gravado. */
  @Post('legs')
  @Roles(...DRIVER_ROLES)
  async save(@Body() dto: RouteLegDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.save(dto, userOf(req));
    if (result.status !== 'CREATED') res.status(HttpStatus.OK);
    return result;
  }

  /** Lote de trechos feitos sem internet. Cada item volta com o seu próprio resultado. */
  @Post('sync')
  @Roles(...DRIVER_ROLES)
  @HttpCode(HttpStatus.OK)
  async sync(@Body() dto: SyncRouteLegsDto, @Req() req: Request) {
    return { results: await this.service.sync(dto.legs, userOf(req)) };
  }

  /** Destinos recentes e inspeções de hoje do próprio motorista: o app retoma a rota em outro celular. */
  @Get('my-day')
  @Roles(...DRIVER_ROLES)
  myDay(@Req() req: Request) {
    return this.service.myDay(userOf(req));
  }

  /** Trechos ainda em andamento do próprio motorista (o app retoma depois de reinstalar). */
  @Get('open')
  @Roles(...DRIVER_ROLES)
  open(@Req() req: Request) {
    return this.service.open(userOf(req));
  }

  /** Km rodados somados para os gráficos do painel (por dia, por frente de trabalho e por veículo). */
  @Get('summary')
  @Roles(...OPERATION_ROLES)
  summary(@Query() query: ReportQueryDto) {
    return this.service.summary(query);
  }

  /** Relatório de km rodados por rota e por motorista, com os dados do motorista e o checklist do dia. */
  @Get('report')
  @Roles(...OPERATION_ROLES)
  report(@Query() query: RouteReportQueryDto) {
    return this.service.report(query);
  }

  /** Exclui a viagem (ida e volta) com os km registrados. Não tem como desfazer: só administrador e gestor. */
  /** Gestor corrige um trecho (ou encerra uma rota esquecida) no portal, com justificativa. */
  @Put('legs/:id')
  @Roles(...PANEL_ROLES)
  managerEdit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManagerEditLegDto, @Req() req: Request) {
    return this.service.managerEdit(id, dto, (req.user as { id: string }).id);
  }

  /** Unifica viagens duplicadas (o gestor escolhe quais). dryRun mostra como fica sem gravar. */
  @Post('trips/merge')
  @Roles(...PANEL_ROLES)
  @HttpCode(HttpStatus.OK)
  mergeTrips(@Body() dto: MergeTripsDto, @Req() req: Request) {
    return this.service.mergeTrips(dto.tripIds, !!dto.dryRun, (req.user as { id: string }).id);
  }

  @Delete('trips/:tripId')
  @Roles(...PANEL_ROLES)
  removeTrip(@Param('tripId', ParseUUIDPipe) tripId: string) {
    return this.service.removeTrip(tripId);
  }
}
