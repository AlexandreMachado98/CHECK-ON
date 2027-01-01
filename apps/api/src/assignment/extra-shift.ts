import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { Request } from 'express';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';
import { AssignmentModule, AssignmentService, clean, dayDate, daySiglas } from './assignment';
import { weeklyLimit, workedHours } from './labor-rules';
import { scheduleVisibleInApp } from '../company/company-settings';
import { absencesToday } from './schedule-utils';

/**
 * Trabalho fora da escala: o colaborador está de folga (ou sem escala) e foi chamado para trabalhar, por exemplo para
 * cobrir uma falta. Ele avisa pelo app, dizendo quem liberou; o portal mostra o aviso e o gestor confirma (vira a escala
 * do dia, com a conferência legal) ou recusa. O trabalho não fica travado esperando a confirmação.
 */

export const EXTRA_REASONS = { COBRIR_FALTA: 'Cobrir falta', TROCA_FOLGA: 'Troca de folga', HORA_EXTRA: 'Hora extra' } as const;
/** Quem pode liberar o trabalho fora da escala. */
const AUTHORIZER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'TST'];
const DRIVER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ExtraShiftDto {
  @IsUUID('all', { message: 'Escolha quem liberou.' })
  authorizerId: string;

  @IsIn(Object.keys(EXTRA_REASONS), { message: 'Escolha o motivo.' })
  reason: keyof typeof EXTRA_REASONS;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

export class ConfirmExtraShiftDto {
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftEnd?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export class RejectExtraShiftDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

export class WeekQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida. Use AAAA-MM-DD.' })
  start?: string;
}

/** Segunda-feira da semana de [day] ("2026-12-09" -> "2026-12-07"). */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

export class ExtraShiftQuery {
  @IsOptional()
  @IsIn(['PENDENTE', 'TODOS'])
  status?: 'PENDENTE' | 'TODOS';
}

@Injectable()
export class ExtraShiftService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly assignments: AssignmentService,
  ) {}

  private requireTenant(): string {
    const tenantId = this.cls.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }

  private authorizers() {
    return this.prisma.user.findMany({
      where: { isActive: true, role: { name: { in: AUTHORIZER_ROLES } } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, role: { select: { name: true } } },
      take: 100,
    });
  }

  /**
   * Até quando vai a ausência de hoje: os dias seguidos com a mesma sigla (até 90 dias), sem passar de um mês que ainda
   * não foi lançado no app (o colaborador não vê a escala de um mês antes de ela sair).
   */
  private async absenceUntil(employeeId: string, day: string, code: string, tenantId: string): Promise<string> {
    const date = dayDate(day);
    const ahead = await this.prisma.scheduleMark.findMany({
      where: { driverId: employeeId, day: { gt: date, lte: new Date(date.getTime() + 90 * 86_400_000) } },
      select: { day: true, code: true },
    });
    const marks = [{ driverId: employeeId, day, code }, ...ahead.map((m) => ({ driverId: employeeId, day: m.day.toISOString().slice(0, 10), code: m.code }))];
    let until = absencesToday(marks, day).get(employeeId)?.until ?? day;
    let month = day.slice(0, 7);
    while (until.slice(0, 7) > month) {
      const [y, m] = month.split('-').map(Number);
      const nextMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
      if (!(await scheduleVisibleInApp(this.prisma as never, tenantId, `${nextMonth}-01`))) {
        until = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
        break;
      }
      month = nextMonth;
    }
    return until;
  }

  /**
   * Situação de hoje para o app: escalado, de folga (tem escala no mês, mas não hoje) ou sem escala (a empresa não
   * usa escala para ele), o aviso de trabalho fora da escala de hoje e quem pode liberar.
   */
  async workStatusFor(userId: string, now = new Date()) {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true, employee: { select: { supervisorId: true } } } });
    if (!account?.employeeId) return null;
    const day = localDay(now, dashboardTimeZone());
    const date = dayDate(day);
    const tenantId = this.cls.get<string>('tenantId');
    // Amanhã (se o mês dele estiver lançado no app): o colaborador sabe o dia seguinte sem abrir a escala.
    const next = new Date(date.getTime() + 86_400_000).toISOString().slice(0, 10);
    const tomorrowFor = async () => ((await scheduleVisibleInApp(this.prisma as never, tenantId, next)) ? this.scheduledDay(account.employeeId!, next) : null);
    // Mês de hoje não lançado no app (ou função desligada): nada de "escalado" ou "folga" hoje. No último dia do mês,
    // com o mês seguinte já lançado, vai só o amanhã (o app não mostra cartão de hoje para SEM_ESCALA sem aviso).
    if (!(await scheduleVisibleInApp(this.prisma as never, tenantId, day))) {
      const tomorrow = next.slice(0, 7) !== day.slice(0, 7) ? await tomorrowFor() : null;
      return tomorrow ? { day, status: 'SEM_ESCALA', absence: null, tomorrow, extraShift: null, authorizers: [], suggestedAuthorizerId: null } : null;
    }
    const from = new Date(date.getTime() - 31 * 86_400_000);
    // Quem já vem marcado em "Quem liberou?": o login do supervisor responsável pelo colaborador, se tiver.
    const supervisorId = account.employee?.supervisorId ?? null;
    const supervisorLogin = supervisorId ? await this.prisma.user.findFirst({ where: { employeeId: supervisorId, isActive: true, role: { name: { in: AUTHORIZER_ROLES } } }, select: { id: true } }) : null;
    const to = new Date(date.getTime() + 31 * 86_400_000);
    const [today, any, extra, authorizers, mark] = await Promise.all([
      this.prisma.assignment.count({ where: { driverId: account.employeeId, day: date } }),
      this.prisma.assignment.count({ where: { driverId: account.employeeId, day: { gte: from, lte: to } } }),
      this.prisma.extraShift.findFirst({ where: { driverId: account.employeeId, day: date }, include: { workFront: { select: { name: true } } } }),
      this.authorizers(),
      this.prisma.scheduleMark.findFirst({ where: { driverId: account.employeeId, day: date }, select: { code: true } }),
    ]);
    // Ausência marcada hoje (férias, atestado...): o app mostra a sigla e o nome no lugar de "hoje é sua folga".
    let absence: { code: string; label: string | null; until: string } | null = null;
    if (!today && mark) {
      const tenant = await this.prisma.tenant.findFirst({ where: { id: this.cls.get<string>('tenantId') }, select: { scheduleLegend: true } });
      const sigla = (await daySiglas(this.prisma, tenant?.scheduleLegend, [account.employeeId], [day])).off(account.employeeId, day);
      absence = { code: sigla.code, label: sigla.codeLabel, until: await this.absenceUntil(account.employeeId, day, mark.code, tenantId) };
    }
    const tomorrow = await tomorrowFor();
    return {
      day,
      status: today ? 'ESCALADO' : any || absence ? 'FOLGA' : 'SEM_ESCALA',
      absence,
      tomorrow,
      extraShift: extra
        ? {
            status: extra.status,
            reason: EXTRA_REASONS[extra.reason as keyof typeof EXTRA_REASONS] ?? extra.reason,
            authorizerName: extra.authorizerName,
            workFrontName: extra.workFront?.name ?? null,
            decisionNote: extra.decisionNote,
          }
        : null,
      authorizers: authorizers.map((u) => ({ id: u.id, name: u.name, role: u.role.name })),
      suggestedAuthorizerId: supervisorLogin?.id ?? (authorizers.length === 1 ? authorizers[0].id : null),
    };
  }

  /** Um dia da escala de um colaborador, como na Minha semana (sigla, turno, veículo, frente). */
  private async scheduledDay(employeeId: string, day: string) {
    const [r, tenant] = await Promise.all([
      this.prisma.assignment.findFirst({
        where: { driverId: employeeId, day: dayDate(day) },
        select: { code: true, shiftStart: true, shiftEnd: true, destinationName: true, vehicle: { select: { plate: true, prefix: true } }, workFront: { select: { name: true } } },
      }),
      this.prisma.tenant.findFirst({ where: { id: this.cls.get<string>('tenantId') }, select: { scheduleLegend: true } }),
    ]);
    const siglas = await daySiglas(this.prisma, tenant?.scheduleLegend, [employeeId], [day]);
    if (!r) return { day, working: false, shiftStart: null, shiftEnd: null, vehicleLabel: null, workFrontName: null, destinationName: null, ...siglas.off(employeeId, day) };
    return {
      day,
      working: true,
      ...siglas.work(day, r),
      shiftStart: r.shiftStart,
      shiftEnd: r.shiftEnd,
      vehicleLabel: r.vehicle ? (r.vehicle.prefix ? `${r.vehicle.plate} · ${r.vehicle.prefix}` : r.vehicle.plate) : null,
      workFrontName: r.workFront?.name ?? null,
      destinationName: r.destinationName,
    };
  }

  /**
   * Minha semana (app): a escala de segunda a domingo de quem está logado, com as horas da semana e o limite da lei.
   * [start]: qualquer dia da semana desejada (padrão: hoje).
   */
  async weekFor(userId: string, start?: string, now = new Date()) {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    if (!account?.employeeId) return null;
    const today = localDay(now, dashboardTimeZone());
    const from = mondayOf(start ?? today);
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
    // Só os meses lançados no app pelo gestor (com a função Escala ligada) aparecem para o colaborador.
    const tenantId = this.cls.get<string>('tenantId');
    const visible = new Set<string>();
    for (const m of new Set(days.map((d) => d.slice(0, 7)))) if (await scheduleVisibleInApp(this.prisma as never, tenantId, `${m}-01`)) visible.add(m);
    const rows = visible.size
      ? await this.prisma.assignment.findMany({
          where: { driverId: account.employeeId, day: { gte: dayDate(days[0]), lte: dayDate(days[6]) } },
          select: { day: true, code: true, shiftStart: true, shiftEnd: true, destinationName: true, notes: true, vehicle: { select: { plate: true, prefix: true } }, workFront: { select: { name: true } } },
        })
      : [];
    const byDay = new Map(rows.filter((r) => visible.has(r.day.toISOString().slice(0, 7))).map((r) => [r.day.toISOString().slice(0, 10), r]));
    // Siglas como na escala do portal (ausência, sigla da empresa, turno ou folga), com as escolhidas na legenda.
    const tenant = visible.size ? await this.prisma.tenant.findFirst({ where: { id: tenantId }, select: { scheduleLegend: true } }) : null;
    const siglas = await daySiglas(this.prisma, tenant?.scheduleLegend, visible.size ? [account.employeeId] : [], days);
    let hours = 0;
    const list = days.map((day) => {
      const r = byDay.get(day);
      if (!r) {
        const sigla = visible.has(day.slice(0, 7)) ? siglas.off(account.employeeId!, day) : { code: null, codeLabel: null, absence: false };
        return { day, working: false, shiftStart: null, shiftEnd: null, vehicleLabel: null, workFrontName: null, destinationName: null, notes: null, ...sigla };
      }
      hours += workedHours({ day, start: r.shiftStart, end: r.shiftEnd }) ?? 0;
      return {
        day,
        working: true,
        ...siglas.work(day, r),
        shiftStart: r.shiftStart,
        shiftEnd: r.shiftEnd,
        vehicleLabel: r.vehicle ? (r.vehicle.prefix ? `${r.vehicle.plate} · ${r.vehicle.prefix}` : r.vehicle.plate) : null,
        workFrontName: r.workFront?.name ?? null,
        destinationName: r.destinationName,
        notes: r.notes,
      };
    });
    // Escala cadastrada (ex.: 4X2): o app mostra o ritmo, porque contar folgas numa semana engana (4x2 não cabe em 7 dias).
    const person = await this.prisma.employee.findFirst({ where: { id: account.employeeId }, select: { workScale: true } }).catch(() => null);
    return { today, from: days[0], to: days[6], hidden: visible.size === 0, days: list, hours: Math.round(hours * 10) / 10, limit: weeklyLimit(days[0]), scale: person?.workScale ?? null };
  }

  /** Aviso do app: "fui chamado para trabalhar hoje", com quem liberou. Repetir o envio só atualiza o aviso. */
  async declare(dto: ExtraShiftDto, userId: string, now = new Date()) {
    const tenantId = this.requireTenant();
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true, name: true } });
    if (!account?.employeeId) throw new BadRequestException('Seu acesso não está ligado a um colaborador. Peça ao gestor para ligar.');
    const day = localDay(now, dashboardTimeZone());
    const date = dayDate(day);
    if (await this.prisma.assignment.count({ where: { driverId: account.employeeId, day: date } })) {
      throw new ConflictException('Você já está na escala de hoje. Não precisa avisar.');
    }
    const authorizer = await this.prisma.user.findFirst({ where: { id: dto.authorizerId, isActive: true, role: { name: { in: AUTHORIZER_ROLES } } }, select: { id: true, name: true } });
    if (!authorizer) throw new NotFoundException('Quem liberou não foi encontrado. Escolha um gestor ou supervisor da lista.');
    if (dto.workFrontId && !(await this.prisma.workFront.count({ where: { id: dto.workFrontId, isActive: true } }))) throw new NotFoundException('Frente de trabalho não encontrada.');
    const existing = await this.prisma.extraShift.findFirst({ where: { driverId: account.employeeId, day: date }, select: { status: true } });
    if (existing?.status === 'CONFIRMADO') throw new ConflictException('O gestor já confirmou seu trabalho de hoje.');
    const data = {
      reason: dto.reason,
      authorizerId: authorizer.id,
      authorizerName: authorizer.name,
      workFrontId: dto.workFrontId ?? null,
      note: clean(dto.note, 300),
      status: 'PENDENTE',
      decidedByName: null,
      decidedAt: null,
      decisionNote: null,
    };
    const saved = await this.prisma.extraShift.upsert({
      where: { tenantId_day_driverId: { tenantId, day: date, driverId: account.employeeId } },
      create: { tenantId, day: date, driverId: account.employeeId, ...data },
      update: data,
    });
    return { id: saved.id, status: saved.status };
  }

  /** Avisos para o portal: os pendentes (padrão) ou também os dos últimos 30 dias. */
  async list(status: 'PENDENTE' | 'TODOS' = 'PENDENTE') {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.prisma.extraShift.findMany({
      where: status === 'PENDENTE' ? { status: 'PENDENTE' } : { OR: [{ status: 'PENDENTE' }, { createdAt: { gte: since } }] },
      orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      include: { driver: { select: { id: true, name: true, matricula: true } }, workFront: { select: { id: true, name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      day: r.day.toISOString().slice(0, 10),
      driver: r.driver,
      workFront: r.workFront,
      reason: r.reason,
      reasonLabel: EXTRA_REASONS[r.reason as keyof typeof EXTRA_REASONS] ?? r.reason,
      authorizerName: r.authorizerName,
      note: r.note,
      status: r.status,
      decidedByName: r.decidedByName,
      decidedAt: r.decidedAt,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
    }));
  }

  private async pending(id: string) {
    const row = await this.prisma.extraShift.findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Aviso não encontrado.');
    if (row.status !== 'PENDENTE') throw new ConflictException('Este aviso já foi respondido.');
    return row;
  }

  private async actorName(userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } });
    return user?.name ?? null;
  }

  /** Confirma: o dia entra na escala (com a conferência legal: fora da lei só com o risco assumido). */
  async confirm(id: string, dto: ConfirmExtraShiftDto, userId: string) {
    const row = await this.pending(id);
    const day = row.day.toISOString().slice(0, 10);
    const reason = EXTRA_REASONS[row.reason as keyof typeof EXTRA_REASONS] ?? row.reason;
    // O gestor já pôs o motorista na escala desse dia depois do aviso: confirma sem apagar o que ele montou.
    const scheduled = await this.prisma.assignment.count({ where: { driverId: row.driverId, day: row.day } });
    // A frente do aviso pode ter sido desativada depois: aí o dia entra sem frente, em vez de dar erro.
    const front = dto.workFrontId !== undefined ? dto.workFrontId : row.workFrontId && (await this.prisma.workFront.count({ where: { id: row.workFrontId, isActive: true } })) ? row.workFrontId : null;
    if (!scheduled) await this.assignments.save(
      {
        day,
        driverId: row.driverId,
        shiftStart: dto.shiftStart ?? null,
        shiftEnd: dto.shiftEnd ?? null,
        vehicleId: dto.vehicleId ?? null,
        workFrontId: front,
        notes: clean(`Fora da escala: ${reason.toLowerCase()}, liberado por ${row.authorizerName}.${row.note ? ` ${row.note}` : ''}`, 300),
        acceptRisk: dto.acceptRisk,
        riskNote: dto.riskNote,
      },
      userId,
    );
    await this.prisma.extraShift.update({ where: { id: row.id }, data: { status: 'CONFIRMADO', decidedByName: await this.actorName(userId), decidedAt: new Date() } });
    return { ok: true };
  }

  async reject(id: string, dto: RejectExtraShiftDto, userId: string) {
    const row = await this.pending(id);
    await this.prisma.extraShift.update({ where: { id: row.id }, data: { status: 'RECUSADO', decidedByName: await this.actorName(userId), decidedAt: new Date(), decisionNote: clean(dto.note, 300) } });
    return { ok: true };
  }
}

const userIdOf = (req: Request) => (req.user as { id: string }).id;

/** App: avisar trabalho fora da escala. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('mobile')
export class ExtraShiftMobileController {
  constructor(private readonly service: ExtraShiftService) {}

  @Get('work-status')
  @Roles(...DRIVER_ROLES)
  status(@Req() req: Request) {
    return this.service.workStatusFor(userIdOf(req));
  }

  @Get('my-week')
  @Roles(...DRIVER_ROLES)
  week(@Query() query: WeekQuery, @Req() req: Request) {
    return this.service.weekFor(userIdOf(req), query.start);
  }

  @Post('extra-shifts')
  @Roles(...DRIVER_ROLES)
  declare(@Body() dto: ExtraShiftDto, @Req() req: Request) {
    return this.service.declare(dto, userIdOf(req));
  }
}

/** Portal: avisos de trabalho fora da escala, para confirmar ou recusar. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...OPERATION_ROLES)
@Controller('assignments/extra-shifts')
export class ExtraShiftController {
  constructor(private readonly service: ExtraShiftService) {}

  @Get()
  list(@Query() query: ExtraShiftQuery) {
    return this.service.list(query.status);
  }

  @Post(':id/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmExtraShiftDto, @Req() req: Request) {
    return this.service.confirm(id, dto, userIdOf(req));
  }

  @Post(':id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectExtraShiftDto, @Req() req: Request) {
    return this.service.reject(id, dto, userIdOf(req));
  }
}

@Module({
  imports: [AssignmentModule],
  controllers: [ExtraShiftMobileController, ExtraShiftController],
  providers: [ExtraShiftService],
  exports: [ExtraShiftService],
})
export class ExtraShiftModule {}
