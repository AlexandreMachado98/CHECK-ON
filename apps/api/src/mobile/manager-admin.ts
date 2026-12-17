import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Injectable, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AssignmentService, ClearScheduleDto, PlanMonthDto, SnapshotsQuery, WorkFrontMonthDto } from '../assignment/assignment';
import { WORK_SCALES } from '../assignment/labor-rules';
import { CYCLES, monthDays, shiftDay, dayDate } from '../assignment/schedule-utils';
import { UserService, type Requester } from '../user/user.service';
import { CreateAccessDto } from '../user/dto/create-access.dto';
import { RoleService } from '../role/role.service';
import { EmployeeService } from '../employee/employee.service';
import { CreateEmployeeDto } from '../employee/dto/create-employee.dto';
import { UpdateEmployeeDto } from '../employee/dto/update-employee.dto';
import { VehicleService } from '../vehicle/vehicle.service';
import { CreateVehicleDto } from '../vehicle/dto/create-vehicle.dto';
import { UpdateVehicleDto } from '../vehicle/dto/update-vehicle.dto';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { CreateMaintenancePlanDto, UpdateMaintenancePlanDto } from '../maintenance/dto/maintenance-plan.dto';
import { NcService } from '../nc/nc.service';
import { UpdateNcDto } from '../nc/dto/update-nc.dto';
import { RouteService } from '../route/route.service';
import { MergeTripsDto } from '../route/route.dto';
import { ChecklistService } from '../checklist/checklist.service';
import { DrivingService } from '../driving/driving.service';
import { SuggestionService } from '../suggestion/suggestion.service';
import { ElectromechanicalService } from '../electromechanical/em.service';
import { CreateEmInspectionDto, ReleaseEmDto } from '../electromechanical/em.dto';
import { UpdateUserDto } from '../user/dto/update-user.dto';
import { assertManagerSession } from './manager-panel';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
/** Cadastros, acessos e exclusões: só gestor e administrador (como no portal). */
const PANEL_MANAGERS = ['ADMIN_EMPRESA', 'GESTOR'];

/** Vencimento editável pelo app: o campo do cadastro que guarda a data de cada tipo. */
export const EXPIRATION_FIELDS = {
  EMPLOYEE: { CNH: 'cnhExpiresAt', INTEGRACAO_EMPRESA: 'companyIntegrationExpiresAt', INTEGRACAO_CLIENTE: 'clientIntegrationExpiresAt' },
  VEHICLE: { CRLV: 'crlvExpiresAt', SEGURO: 'insuranceExpiresAt', TACOGRAFO: 'tachographExpiresAt' },
} as const;

export class ExpirationUpdateDto {
  @IsIn(['EMPLOYEE', 'VEHICLE'], { message: 'Tipo inválido.' })
  type: 'EMPLOYEE' | 'VEHICLE';

  @IsUUID('all', { message: 'Cadastro inválido.' })
  id: string;

  @IsIn(['CNH', 'INTEGRACAO_EMPRESA', 'INTEGRACAO_CLIENTE', 'CRLV', 'SEGURO', 'TACOGRAFO', 'TREINAMENTO'], { message: 'Este vencimento só pode ser alterado no portal.' })
  kind: string;

  /** Treinamento: o registro do treinamento (vem na lista de vencimentos). */
  @IsOptional()
  @IsUUID('all', { message: 'Treinamento inválido.' })
  refId?: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida. Use AAAA-MM-DD.' })
  expiresAt: string;
}

/** Escala de trabalho do cadastro (5X2, 4X2...; vazio: sem escala) e se a pessoa é folguista. */
export class EmployeeScaleDto {
  @IsOptional()
  @IsString()
  @MaxLength(10)
  scale?: string | null;

  @IsBoolean()
  relief: boolean;
}

/** Perfil e bloqueio de um acesso que já existe (a senha não muda aqui). */
export class AccessUpdateDto {
  @IsOptional()
  @IsUUID('all', { message: 'Perfil inválido.' })
  roleId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class TeamQuery {
  @Matches(/^\d{4}-\d{2}$/, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  /** Frentes separadas por vírgula. */
  @IsOptional()
  @Matches(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,19}$/i, { message: 'Frente de trabalho inválida.' })
  frentes?: string;
}

/** Horário mais frequente da pessoa (função pura, testável): o que ela costuma fazer vira a sugestão. */
export function usualHours(rows: { start: string | null; end: string | null }[]): { start: string; end: string } | null {
  const count = new Map<string, number>();
  for (const r of rows) if (r.start && r.end) count.set(`${r.start}-${r.end}`, (count.get(`${r.start}-${r.end}`) ?? 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (!best) return null;
  const [start, end] = best[0].split('-');
  return { start, end };
}

/** Escalas que a geração automática aceita: duas folgas ou mais no ciclo (função pura). */
export const twoOrMoreOff = (code: string | null | undefined) => !!code && (CYCLES[code]?.off ?? 0) >= 2;

/** Resumo da prévia/gravação para a tela do celular (sem a grade de todos os dias). */
export function planSummary(r: {
  saved: boolean;
  written?: number;
  from: string;
  to: string;
  rows: { id: string; name: string; relief: boolean; front: string | null; scale: string | null; workDays: number; sundaysOff: number }[];
  gaps: { day: string; missing: number; front: string; letter: string }[];
  extraReliefNeeded: number | null;
  issues: { id: string; name: string; errors: { message: string }[] }[];
}) {
  return {
    saved: r.saved,
    written: r.written ?? 0,
    from: r.from,
    to: r.to,
    rows: r.rows.map((x) => ({ id: x.id, name: x.name, relief: x.relief, front: x.front, scale: x.scale, workDays: x.workDays, sundaysOff: x.sundaysOff })),
    gapCount: r.gaps.reduce((s, g) => s + g.missing, 0),
    gaps: r.gaps.slice(0, 40).map((g) => ({ day: g.day, missing: g.missing, front: g.front, letter: g.letter })),
    extraReliefNeeded: r.extraReliefNeeded,
    issues: r.issues.flatMap((i) => i.errors.map((e) => `${i.name}: ${e.message}`)).slice(0, 60),
  };
}

const userIdOf = (req: Request) => (req.user as { id: string }).id;
const session = (req: Request) => assertManagerSession(req.user as { channel?: string | null });

@Injectable()
export class ManagerAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** Listas dos formulários: contratos, frotas, frentes, funções e escalas. */
  async options() {
    const [units, fleets, fronts, functions] = await Promise.all([
      this.prisma.unit.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.prisma.fleet.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unit: { select: { name: true } } } }),
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unit: { select: { name: true } } } }),
      this.prisma.jobFunction.findMany({ orderBy: { name: 'asc' }, select: { name: true } }),
    ]);
    return {
      units,
      fleets: fleets.map((f) => ({ id: f.id, name: f.name, unit: f.unit.name })),
      fronts: fronts.map((f) => ({ id: f.id, name: f.name, unit: f.unit.name })),
      jobFunctions: functions.map((f) => f.name),
      scales: WORK_SCALES.map((s) => ({ code: s.code, label: s.label, automatic: twoOrMoreOff(s.code) })),
    };
  }

  /** Um colaborador com os campos do formulário do app. */
  async employee(id: string) {
    const e = await this.prisma.employee.findFirst({
      where: { id },
      select: { id: true, name: true, matricula: true, jobTitle: true, phone: true, admissionDate: true, cnhNumber: true, cnhCategory: true, cnhExpiresAt: true, workScale: true, isRelief: true, isActive: true, units: { select: { unitId: true } } },
    });
    if (!e) throw new BadRequestException('Colaborador não encontrado.');
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return { ...e, admissionDate: day(e.admissionDate), cnhExpiresAt: day(e.cnhExpiresAt), units: undefined, unitIds: e.units.map((u) => u.unitId) };
  }

  /**
   * Marca ou desmarca o folguista (como o portal: quem deixa de ser folguista solta o grupo dele; quem passa a ser
   * sai do grupo de outro folguista).
   */
  async setRelief(id: string, relief: boolean) {
    const e = await this.prisma.employee.findFirst({ where: { id, isActive: true }, select: { id: true } });
    if (!e) throw new BadRequestException('Colaborador não encontrado.');
    await this.prisma.$transaction([
      this.prisma.employee.update({ where: { id }, data: { isRelief: relief, reliefId: null } }),
      ...(relief ? [] : [this.prisma.employee.updateMany({ where: { reliefId: id }, data: { reliefId: null } })]),
    ]);
  }

  /** Nova validade de um treinamento do colaborador. */
  async setTraining(employeeId: string, trainingId: string, expiresAt: string) {
    const e = await this.prisma.employee.findFirst({ where: { id: employeeId }, select: { id: true } });
    if (!e) throw new BadRequestException('Colaborador não encontrado.');
    const r = await this.prisma.employeeTraining.updateMany({ where: { id: trainingId, employeeId }, data: { expiresAt: new Date(`${expiresAt}T12:00:00Z`), noExpiry: false } });
    if (!r.count) throw new BadRequestException('Treinamento não encontrado.');
  }

  /** Veículos (ativos e inativos) com os campos do formulário do app. */
  async vehicles() {
    const rows = await this.prisma.vehicle.findMany({
      orderBy: [{ isActive: 'desc' }, { plate: 'asc' }],
      take: 1000,
      select: { id: true, plate: true, prefix: true, brand: true, model: true, year: true, fleetId: true, isActive: true, status: true, mileage: true, crlvExpiresAt: true, insuranceExpiresAt: true, tachographExpiresAt: true, fleet: { select: { name: true } } },
    });
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      items: rows.map((v) => ({ ...v, fleet: v.fleet.name, crlvExpiresAt: day(v.crlvExpiresAt), insuranceExpiresAt: day(v.insuranceExpiresAt), tachographExpiresAt: day(v.tachographExpiresAt) })),
    };
  }

  /**
   * Equipe sugerida para a escala automática das frentes: quem trabalhou nelas (últimos 60 dias), com a escala do
   * cadastro (ou 5x2) e o horário que costuma fazer; folguistas à parte. Os demais colaboradores vêm para escolher.
   */
  async team(month: string, frontIds: string[]) {
    const days = monthDays(month);
    const since = dayDate(shiftDay(days[0], -60));
    const until = dayDate(days[days.length - 1]);
    const [people, recent] = await Promise.all([
      this.prisma.employee.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, take: 500, select: { id: true, name: true, matricula: true, workScale: true, isRelief: true } }),
      this.prisma.assignment.findMany({
        where: { day: { gte: since, lte: until } },
        orderBy: { day: 'desc' },
        select: { driverId: true, workFrontId: true, shiftStart: true, shiftEnd: true },
      }),
    ]);
    const frontOf = new Map<string, string>();
    const hours = new Map<string, { start: string | null; end: string | null }[]>();
    for (const r of recent) {
      if (r.workFrontId && frontIds.includes(r.workFrontId) && !frontOf.has(r.driverId)) frontOf.set(r.driverId, r.workFrontId);
      hours.set(r.driverId, [...(hours.get(r.driverId) ?? []), { start: r.shiftStart, end: r.shiftEnd }]);
    }
    return {
      month,
      people: people.map((p) => {
        const usual = usualHours(hours.get(p.id) ?? []);
        return {
          id: p.id,
          name: p.name,
          matricula: p.matricula,
          relief: p.isRelief,
          frontId: frontOf.get(p.id) ?? null,
          scale: twoOrMoreOff(p.workScale) ? p.workScale! : '5X2',
          registeredScale: p.workScale,
          start: usual?.start ?? '07:00',
          end: usual?.end ?? '16:00',
        };
      }),
    };
  }
}

/**
 * Administração pelo app do gestor (as mesmas regras e serviços do portal): acesso dos colaboradores, escala
 * automática do mês (gerar, limpar, restaurar, mudar de frente), cadastro de colaborador e veículo, planos de
 * manutenção, viagens, NCs, inspeções e vencimentos.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_MANAGERS)
@Controller('mobile/gestao')
export class ManagerAdminController {
  constructor(
    private readonly service: ManagerAdminService,
    private readonly users: UserService,
    private readonly roles: RoleService,
    private readonly employees: EmployeeService,
    private readonly vehicles: VehicleService,
    private readonly assignments: AssignmentService,
    private readonly maintenance: MaintenanceService,
    private readonly ncs: NcService,
    private readonly routes: RouteService,
    private readonly checklists: ChecklistService,
    private readonly em: ElectromechanicalService,
    private readonly driving: DrivingService,
    private readonly suggestions: SuggestionService,
  ) {}

  // ---- Acesso ----
  @Get('acesso/perfis')
  accessRoles(@Req() req: Request) {
    session(req);
    return this.roles.findAssignable((req.user as { role: string }).role);
  }

  @Post('acesso')
  createAccess(@Body() dto: CreateAccessDto, @Req() req: Request) {
    session(req);
    return this.users.createAccess(dto, req.user as Requester);
  }

  @Post('acesso/:userId/senha')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Param('userId', ParseUUIDPipe) userId: string, @Req() req: Request) {
    session(req);
    return this.users.resetPassword(userId, req.user as Requester);
  }

  @Patch('acesso/:userId')
  async updateAccess(@Param('userId', ParseUUIDPipe) userId: string, @Body() dto: AccessUpdateDto, @Req() req: Request) {
    session(req);
    await this.users.update(userId, dto as UpdateUserDto, req.user as Requester);
    return { ok: true };
  }

  // ---- Cadastros ----
  @Get('cadastro/opcoes')
  @Roles(...MANAGER_ROLES)
  options(@Req() req: Request) {
    session(req);
    return this.service.options();
  }

  @Get('cadastro/colaboradores/:id')
  employee(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    return this.service.employee(id);
  }

  @Post('cadastro/colaboradores')
  async createEmployee(@Body() dto: CreateEmployeeDto, @Req() req: Request) {
    session(req);
    const e = await this.employees.create(dto);
    return { id: e.id };
  }

  @Patch('cadastro/colaboradores/:id')
  async updateEmployee(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEmployeeDto, @Req() req: Request) {
    session(req);
    await this.employees.update(id, dto);
    return { ok: true };
  }

  /** Escala de trabalho e folguista do colaborador (o que o gerador da escala usa). */
  @Put('cadastro/colaboradores/:id/escala')
  async employeeScale(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmployeeScaleDto, @Req() req: Request) {
    session(req);
    await this.assignments.setScale({ driverIds: [id], scale: dto.scale || null } as never);
    await this.service.setRelief(id, dto.relief);
    return { ok: true };
  }

  @Get('cadastro/veiculos')
  vehicleList(@Req() req: Request) {
    session(req);
    return this.service.vehicles();
  }

  @Post('cadastro/veiculos')
  async createVehicle(@Body() dto: CreateVehicleDto, @Req() req: Request) {
    session(req);
    const v = await this.vehicles.create(dto);
    return { id: (v as { id: string }).id };
  }

  @Patch('cadastro/veiculos/:id')
  async updateVehicle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateVehicleDto, @Req() req: Request) {
    session(req);
    // Campo apagado no app chega vazio: grava sem valor.
    const blank = (v: string | undefined) => (v === '' ? (null as unknown as string) : v);
    await this.vehicles.update(id, { ...dto, prefix: blank(dto.prefix), brand: blank(dto.brand), model: blank(dto.model) });
    return { ok: true };
  }

  /** Corrige a data de um vencimento (CNH, integrações, CRLV, seguro, tacógrafo) direto da lista. */
  @Put('vencimentos')
  async expiration(@Body() dto: ExpirationUpdateDto, @Req() req: Request) {
    session(req);
    if (dto.kind === 'TREINAMENTO') {
      if (dto.type !== 'EMPLOYEE' || !dto.refId) throw new BadRequestException('Treinamento inválido.');
      await this.service.setTraining(dto.id, dto.refId, dto.expiresAt);
      return { ok: true };
    }
    const field = (EXPIRATION_FIELDS[dto.type] as Record<string, string>)[dto.kind];
    if (!field) throw new BadRequestException('Este vencimento não é deste cadastro.');
    if (dto.type === 'EMPLOYEE') await this.employees.update(dto.id, { [field]: dto.expiresAt } as UpdateEmployeeDto);
    else await this.vehicles.update(dto.id, { [field]: dto.expiresAt } as UpdateVehicleDto);
    return { ok: true };
  }

  // ---- Inspeção eletromecânica (laudo) ----
  /** Situação da eletromecânica do veículo, laudos e liberações (supervisor também consulta, como no portal). */
  @Get('eletromecanica/:vehicleId')
  @Roles(...MANAGER_ROLES)
  async emVehicle(@Param('vehicleId', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    const r = await this.em.vehicle(id);
    return {
      em: r.em,
      releaseMaxDays: r.releaseMaxDays,
      inspections: r.inspections.slice(0, 10).map((i) => ({ id: i.id, performedAt: i.performedAt, expiresAt: i.expiresAt, provider: i.provider, reportNumber: i.reportNumber })),
      releases: r.releases.slice(0, 5).map((x) => ({ id: x.id, until: x.until, reason: x.reason })),
    };
  }

  @Post('eletromecanica')
  async emCreate(@Body() dto: CreateEmInspectionDto, @Req() req: Request) {
    session(req);
    await this.em.create(dto, { id: userIdOf(req) });
    return { ok: true };
  }

  @Post('eletromecanica/:vehicleId/liberar')
  @HttpCode(HttpStatus.OK)
  async emRelease(@Param('vehicleId', ParseUUIDPipe) id: string, @Body() dto: ReleaseEmDto, @Req() req: Request) {
    session(req);
    await this.em.release(id, dto, { id: userIdOf(req) });
    return { ok: true };
  }

  @Delete('eletromecanica/:vehicleId/liberar')
  async emEndRelease(@Param('vehicleId', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    await this.em.endRelease(id);
    return { ok: true };
  }

  // ---- Escala automática ----
  @Get('escala/equipe')
  team(@Query() query: TeamQuery, @Req() req: Request) {
    session(req);
    return this.service.team(query.month, query.frentes ? query.frentes.split(',') : []);
  }

  /** Prévia (sem confirm) ou gravação da escala do mês, com o mesmo motor do portal. */
  @Post('escala/gerar')
  @HttpCode(HttpStatus.OK)
  async plan(@Body() dto: PlanMonthDto, @Req() req: Request) {
    session(req);
    return planSummary((await this.assignments.planMonth(dto, userIdOf(req))) as never);
  }

  @Post('escala/limpar')
  @HttpCode(HttpStatus.OK)
  clear(@Body() dto: ClearScheduleDto, @Req() req: Request) {
    session(req);
    return this.assignments.clearMonth(dto, userIdOf(req));
  }

  @Get('escala/versoes')
  snapshots(@Query() query: SnapshotsQuery, @Req() req: Request) {
    session(req);
    return this.assignments.snapshots(query.month);
  }

  @Post('escala/versoes/:id/restaurar')
  @HttpCode(HttpStatus.OK)
  restore(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    return this.assignments.restoreSnapshot(id, userIdOf(req));
  }

  /** Muda a frente de trabalho dos colaboradores nos dias de escala do mês (a partir de um dia). */
  @Put('escala/frente')
  front(@Body() dto: WorkFrontMonthDto, @Req() req: Request) {
    session(req);
    return this.assignments.setFront(dto, userIdOf(req));
  }

  // ---- Manutenção ----
  @Get('manutencao/planos')
  async plans(@Req() req: Request) {
    session(req);
    const plans = await this.maintenance.listPlans();
    return {
      items: plans.map((p) => ({ id: p.id, name: p.name, intervalKm: p.intervalKm, intervalDays: p.intervalDays, warnBeforeKm: p.warnBeforeKm, fleetId: p.fleetId, fleet: p.fleet?.name ?? null, canEdit: p.canEdit })),
    };
  }

  @Post('manutencao/planos')
  async createPlan(@Body() dto: CreateMaintenancePlanDto, @Req() req: Request) {
    session(req);
    await this.maintenance.createPlan(dto);
    return { ok: true };
  }

  @Patch('manutencao/planos/:id')
  async updatePlan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMaintenancePlanDto, @Req() req: Request) {
    session(req);
    await this.maintenance.updatePlan(id, dto);
    return { ok: true };
  }

  @Delete('manutencao/planos/:id')
  async removePlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    await this.maintenance.removePlan(id);
    return { ok: true };
  }

  // ---- Rotas ----
  @Post('rotas/unificar')
  @HttpCode(HttpStatus.OK)
  merge(@Body() dto: MergeTripsDto, @Req() req: Request) {
    session(req);
    return this.routes.mergeTrips(dto.tripIds, !!dto.dryRun, userIdOf(req));
  }

  @Delete('rotas/viagens/:tripId')
  async removeTrip(@Param('tripId', ParseUUIDPipe) tripId: string, @Req() req: Request) {
    session(req);
    await this.routes.removeTrip(tripId);
    return { ok: true };
  }

  // ---- NCs e inspeções ----
  /** Situação, gravidade e observação da NC (o supervisor também ajusta, como no portal). */
  @Patch('ncs/:id')
  @Roles(...MANAGER_ROLES)
  async updateNc(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNcDto, @Req() req: Request) {
    session(req);
    await this.ncs.update(id, dto, userIdOf(req));
    return { ok: true };
  }

  /** Avaliação ou sugestão de teste: sai da nota e das contas (não tem como desfazer). */
  @Delete('avaliacoes/:id')
  async removeRating(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    await this.driving.remove(id);
    return { ok: true };
  }

  @Delete('sugestoes/:id')
  async removeSuggestion(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    await this.suggestions.remove(id);
    return { ok: true };
  }

  @Delete('inspecoes/:id')
  async removeInspection(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    session(req);
    await this.checklists.remove(id);
    return { ok: true };
  }
}
