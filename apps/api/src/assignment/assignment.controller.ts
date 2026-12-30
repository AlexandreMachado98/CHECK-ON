/** Rotas da escala na API (/assignments). */
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { SchedulePublicationDto, AssignmentCandidatesQuery, AssignmentDayQuery, AssignmentMonthQuery, AutoScheduleDto, BulkAssignmentDto, ClearScheduleDto, ContinueMonthDto, CopyAssignmentsDto, FrontMembersQuery, LegendDto, PlanMonthDto, SaveAssignmentDto, ScheduleMarkDto, ShiftMonthDto, SnapshotsQuery, VehicleMonthDto, WorkFrontMonthDto, WorkScaleDto, WorkDaysDto } from './assignment.dto';
import { AssignmentService } from './assignment.service';

export const userIdOf = (req: Request) => (req.user as { id: string }).id;

/** Escala do dia (portal): gestor e supervisor organizam veículo, frente e destino de cada motorista. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...OPERATION_ROLES)
@Controller('assignments')
export class AssignmentController {
  constructor(private readonly service: AssignmentService) {}

  @Get()
  day(@Query() query: AssignmentDayQuery) {
    return this.service.day(query.day);
  }

  @Put()
  save(@Body() dto: SaveAssignmentDto, @Req() req: Request) {
    return this.service.save(dto, userIdOf(req));
  }

  @Get('rules')
  rules() {
    return this.service.rules();
  }

  @Get('candidates')
  candidates(@Query() query: AssignmentCandidatesQuery) {
    return this.service.candidates(query.day, query.start, query.end);
  }

  @Get('front-members')
  frontMembers(@Query() query: FrontMembersQuery) {
    return this.service.frontMembers(query.workFrontId, query.month);
  }

  /** A escala do mês já foi lançada no app dos colaboradores? (e se a função Escala está ligada) */
  @Get('publication')
  publication(@Query() query: SnapshotsQuery) {
    return this.service.publication(query.month);
  }

  /** Lança (ou tira) a escala do mês no app dos colaboradores. */
  @Put('publication')
  setPublication(@Body() dto: SchedulePublicationDto, @Req() req: Request) {
    return this.service.setPublication(dto, userIdOf(req));
  }

  @Post('clear')
  clearMonth(@Body() dto: ClearScheduleDto, @Req() req: Request) {
    return this.service.clearMonth(dto, userIdOf(req));
  }

  @Get('snapshots')
  snapshots(@Query() query: SnapshotsQuery) {
    return this.service.snapshots(query.month);
  }

  @Post('snapshots/:id/restore')
  restoreSnapshot(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.service.restoreSnapshot(id, userIdOf(req));
  }

  @Post('plan')
  planMonth(@Body() dto: PlanMonthDto, @Req() req: Request) {
    return this.service.planMonth(dto, userIdOf(req));
  }

  @Post('auto')
  autoSchedule(@Body() dto: AutoScheduleDto, @Req() req: Request) {
    return this.service.autoSchedule(dto, userIdOf(req));
  }

  @Post('continue')
  continueMonth(@Body() dto: ContinueMonthDto, @Req() req: Request) {
    return this.service.continueMonth(dto, userIdOf(req));
  }

  @Put('scale')
  setScale(@Body() dto: WorkScaleDto) {
    return this.service.setScale(dto);
  }

  @Put('vehicle')
  setVehicle(@Body() dto: VehicleMonthDto, @Req() req: Request) {
    return this.service.setVehicle(dto, userIdOf(req));
  }

  @Put('shift')
  setShift(@Body() dto: ShiftMonthDto, @Req() req: Request) {
    return this.service.setShift(dto, userIdOf(req));
  }

  @Get('legend')
  legend() {
    return this.service.legend();
  }

  @Put('legend')
  saveLegend(@Body() dto: LegendDto) {
    return this.service.saveLegend(dto);
  }

  /** Ausência da legenda (férias, atestado...) num período do colaborador; sem sigla, tira as marcas. */
  @Put('mark')
  mark(@Body() dto: ScheduleMarkDto, @Req() req: Request) {
    return this.service.mark(dto, userIdOf(req));
  }

  @Put('front')
  setFront(@Body() dto: WorkFrontMonthDto, @Req() req: Request) {
    return this.service.setFront(dto, userIdOf(req));
  }

  @Get('month')
  month(@Query() query: AssignmentMonthQuery) {
    return this.service.month(query.month);
  }

  /** Dias de trabalho de um colaborador no mês, marcados um a um (os outros dias ficam de folga). */
  @Put('work-days')
  setWorkDays(@Body() dto: WorkDaysDto, @Req() req: Request) {
    return this.service.setWorkDays(dto, userIdOf(req));
  }

  @Post('bulk')
  bulk(@Body() dto: BulkAssignmentDto, @Req() req: Request) {
    return this.service.bulk(dto, userIdOf(req));
  }

  @Post('copy')
  copy(@Body() dto: CopyAssignmentsDto, @Req() req: Request) {
    return this.service.copy(dto, userIdOf(req));
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
