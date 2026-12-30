import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { Request } from 'express';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { clean, dayDate, markedKeys, monthDays, newIssues } from './assignment';
import { rulesFor, type ScheduleDay } from './labor-rules';

/**
 * Folguista: motorista que cobre as folgas de um grupo. A escala dele é montada nos dias em que alguém do grupo
 * folga, assumindo o posto (turno, veículo, frente, destino) de quem está de folga. A escala dos outros não muda.
 */

const MONTH = /^\d{4}-\d{2}$/;

export class ReliefGroupDto {
  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId: string;

  @IsBoolean()
  isRelief: boolean;

  /** Motoristas que ele cobre. */
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true, message: 'Motorista inválido.' })
  covers: string[];
}

export class ReliefPlanDto {
  @IsUUID('all', { message: 'Folguista inválido.' })
  driverId: string;

  @Matches(MONTH, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  /** false: só a prévia; true: grava nos dias vazios do folguista. */
  @IsOptional()
  @IsBoolean()
  apply?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export interface Station { start: string | null; end: string | null; vehicleId: string | null; workFrontId: string | null; destinationName: string | null }
export interface Covered { id: string; name: string; days: Map<string, Station> }
export interface PlanDay { day: string; cover: { id: string; name: string } | null; uncovered: { id: string; name: string }[]; post: Station | null; existing: boolean }

/** Posto de quem está de folga: o do dia de trabalho mais perto (antes; senão depois) no mesmo mês. */
export function postFor(days: string[], worked: Map<string, Station>, day: string): Station | null {
  const i = days.indexOf(day);
  for (let k = 1; k < days.length; k++) {
    const before = days[i - k];
    if (before && worked.has(before)) return worked.get(before)!;
    const after = days[i + k];
    if (after && worked.has(after)) return worked.get(after)!;
  }
  return null;
}

/**
 * Prévia da escala do folguista: em cada dia, quem do grupo está de folga (sem escala no dia, mas com escala no mês).
 * Cobre o primeiro (ordem do grupo); os outros ficam "sem cobertura". Dia que o folguista já tem na escala fica como está.
 */
export function planRelief(days: string[], group: Covered[], reliefDays: Set<string>): PlanDay[] {
  const active = group.filter((g) => g.days.size > 0);
  return days.map((day) => {
    const off = active.filter((g) => !g.days.has(day));
    const existing = reliefDays.has(day);
    const first = existing ? null : off[0] ?? null;
    return {
      day,
      cover: first ? { id: first.id, name: first.name } : null,
      uncovered: (existing ? off : off.slice(1)).map((g) => ({ id: g.id, name: g.name })),
      post: first ? postFor(days, first.days, day) : null,
      existing,
    };
  });
}

@Injectable()
export class ReliefService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  private requireTenant(): string {
    const tenantId = this.cls.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }

  /** Folguistas e os grupos, mais os motoristas que podem entrar num grupo. */
  async list() {
    const people = await this.prisma.employee.findMany({
      where: { isActive: true, OR: [{ jobTitle: 'MOTORISTA' }, { user: { role: { name: 'MOTORISTA' } } }, { isRelief: true }] },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, matricula: true, isRelief: true, reliefId: true },
    });
    return {
      relief: people.filter((p) => p.isRelief).map((r) => ({ id: r.id, name: r.name, covers: people.filter((p) => p.reliefId === r.id).map((p) => ({ id: p.id, name: p.name })) })),
      drivers: people.map((p) => ({ id: p.id, name: p.name, matricula: p.matricula, isRelief: p.isRelief, reliefId: p.reliefId })),
    };
  }

  /** Marca (ou desmarca) o folguista e define quem ele cobre. Não mexe na escala de ninguém. */
  async setGroup(dto: ReliefGroupDto) {
    const ids = [...new Set(dto.covers.filter((id) => id !== dto.driverId))];
    const found = await this.prisma.employee.findMany({ where: { id: { in: [dto.driverId, ...ids] }, isActive: true }, select: { id: true, isRelief: true } });
    if (!found.some((e) => e.id === dto.driverId)) throw new NotFoundException('Motorista não encontrado.');
    if (found.length !== ids.length + 1) throw new NotFoundException('Algum motorista do grupo não foi encontrado.');
    if (dto.isRelief && found.some((e) => ids.includes(e.id) && e.isRelief)) throw new BadRequestException('Um folguista não pode estar no grupo de outro folguista.');
    await this.prisma.$transaction([
      this.prisma.employee.update({ where: { id: dto.driverId }, data: { isRelief: dto.isRelief, reliefId: null } }),
      this.prisma.employee.updateMany({ where: { reliefId: dto.driverId, id: { notIn: dto.isRelief ? ids : [] } }, data: { reliefId: null } }),
      ...(dto.isRelief && ids.length ? [this.prisma.employee.updateMany({ where: { id: { in: ids } }, data: { reliefId: dto.driverId } })] : []),
    ]);
    return { ok: true, covers: dto.isRelief ? ids.length : 0 };
  }

  /** Prévia (ou gravação) da escala do folguista no mês. */
  async plan(dto: ReliefPlanDto, userId: string) {
    const tenantId = this.requireTenant();
    const relief = await this.prisma.employee.findFirst({ where: { id: dto.driverId, isActive: true }, select: { id: true, name: true, isRelief: true } });
    if (!relief?.isRelief) throw new BadRequestException('Marque o motorista como folguista e escolha quem ele cobre.');
    const days = monthDays(dto.month);
    const range = { gte: dayDate(days[0]), lte: dayDate(days[days.length - 1]) };
    const members = await this.prisma.employee.findMany({ where: { reliefId: relief.id, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
    if (!members.length) throw new BadRequestException('O folguista ainda não tem motoristas para cobrir.');
    const rows = await this.prisma.assignment.findMany({
      where: { day: range, driverId: { in: [relief.id, ...members.map((m) => m.id)] } },
      select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, vehicleId: true, workFrontId: true, destinationName: true },
    });
    const byDriver = new Map<string, Map<string, Station>>();
    for (const r of rows) {
      const m = byDriver.get(r.driverId) ?? new Map<string, Station>();
      m.set(r.day.toISOString().slice(0, 10), { start: r.shiftStart, end: r.shiftEnd, vehicleId: r.vehicleId, workFrontId: r.workFrontId, destinationName: r.destinationName });
      byDriver.set(r.driverId, m);
    }
    // Dias em que o folguista já trabalha ou está ausente (férias, atestado...): nesses ele não cobre ninguém.
    const reliefMarked = await markedKeys(this.prisma, [relief.id], days[0], days[days.length - 1]);
    const reliefDays = new Set([...(byDriver.get(relief.id)?.keys() ?? []), ...[...reliefMarked].map((k) => k.split('|')[1])]);
    // Veículo do posto: só se ninguém estiver com ele no dia (no 1x1, o parceiro de quem folga usa o mesmo veículo).
    const busy = new Set(
      (await this.prisma.assignment.findMany({ where: { day: range, vehicleId: { not: null } }, select: { day: true, vehicleId: true } }))
        .map((r) => `${r.day.toISOString().slice(0, 10)}|${r.vehicleId}`),
    );
    const group: Covered[] = members.map((m) => ({ id: m.id, name: m.name, days: byDriver.get(m.id) ?? new Map() }));
    const plan = planRelief(days, group, reliefDays);
    const toWrite = plan.filter((d) => d.cover && d.post);

    // Conferência da lei para o próprio folguista (o mês, com a semana anterior para a virada).
    const before = new Date(range.gte.getTime() - 7 * 86_400_000);
    const own = await this.prisma.assignment.findMany({ where: { driverId: relief.id, day: { gte: before, lte: range.lte } }, select: { day: true, shiftStart: true, shiftEnd: true } });
    const current = new Map<string, ScheduleDay>(own.map((r) => {
      const day = r.day.toISOString().slice(0, 10);
      return [day, { day, start: r.shiftStart, end: r.shiftEnd }];
    }));
    const changes = new Map<string, ScheduleDay | null>(toWrite.map((d) => [d.day, { day: d.day, start: d.post!.start, end: d.post!.end }]));
    const { errors, alerts } = changes.size ? newIssues(current, changes) : { errors: [], alerts: [] };
    const summary = {
      covered: toWrite.length,
      uncovered: plan.reduce((n, d) => n + d.uncovered.length, 0),
      existing: plan.filter((d) => d.existing).length,
      off: plan.filter((d) => !d.existing && !d.cover).length,
      noSchedule: group.filter((g) => !g.days.size).map((g) => g.name),
    };
    const out = { month: dto.month, relief: { id: relief.id, name: relief.name }, days: plan.map((d) => ({ ...d, post: d.post ? { start: d.post.start, end: d.post.end } : null })), summary, issues: [...errors, ...alerts], rules: rulesFor([...errors, ...alerts]) };
    if (!dto.apply) return out;

    const note = clean(dto.riskNote, 500);
    if (errors.length && !dto.acceptRisk) {
      throw new ConflictException({ statusCode: 409, code: 'LEGAL_RISK', message: 'A escala do folguista fica fora da lei. Revise ou assuma o risco com uma justificativa.', issues: [...errors, ...alerts], rules: rulesFor([...errors, ...alerts]) });
    }
    if (errors.length && (!note || note.length < 10)) throw new BadRequestException('Para gravar fora da lei, escreva a justificativa (pelo menos 10 letras).');
    const actor = (await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } }))?.name ?? null;
    const risk = errors.length ? { riskAcceptedBy: actor, riskAcceptedAt: new Date(), riskNote: note } : {};
    if (toWrite.length) {
      await this.prisma.assignment.createMany({
        data: toWrite.map((d) => ({
          tenantId,
          driverId: relief.id,
          day: dayDate(d.day),
          shiftStart: d.post!.start,
          shiftEnd: d.post!.end,
          vehicleId: d.post!.vehicleId && !busy.has(`${d.day}|${d.post!.vehicleId}`) ? d.post!.vehicleId : null,
          workFrontId: d.post!.workFrontId,
          destinationName: d.post!.destinationName,
          notes: `Cobre a folga de ${d.cover!.name}`,
          updatedByName: actor,
          ...risk,
        })),
        skipDuplicates: true,
      });
    }
    return { ...out, saved: toWrite.length };
  }
}

const userIdOf = (req: Request) => (req.user as { id: string }).id;

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...OPERATION_ROLES)
@Controller('assignments/relief')
export class ReliefController {
  constructor(private readonly service: ReliefService) {}

  @Get()
  list() {
    return this.service.list();
  }

  @Put()
  setGroup(@Body() dto: ReliefGroupDto) {
    return this.service.setGroup(dto);
  }

  @Post('plan')
  plan(@Body() dto: ReliefPlanDto, @Req() req: Request) {
    return this.service.plan(dto, userIdOf(req));
  }
}

@Module({ controllers: [ReliefController], providers: [ReliefService] })
export class ReliefModule {}
