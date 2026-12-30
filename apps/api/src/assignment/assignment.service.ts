/** Serviço da escala: lê e grava no banco usando as regras de schedule-utils e a conferência da lei. */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { PrismaService } from '../prisma/prisma.service';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';
import { parseScale, planCoverage, sundayDebtOf } from './coverage-plan';
import { PRINT_NOTES, RULES, WORK_SCALES, checkSchedule, scaleRhythmIssues, sundayStreakIssues, monthLimit, rulesFor, scaleOf, type Issue, type ScheduleDay } from './labor-rules';
import { SchedulePublicationDto, AutoScheduleDto, BulkAssignmentDto, ClearScheduleDto, ContinueMonthDto, CopyAssignmentsDto, LegendDto, PlanMemberDto, PlanMonthDto, SaveAssignmentDto, ScheduleMarkDto, ShiftMonthDto, VehicleMonthDto, WorkDaysDto, WorkFrontMonthDto, WorkScaleDto } from './assignment.dto';
import { CYCLES, DAY_MS, FIXED_CODES, MAX_SNAPSHOTS, PatternDay, SCALE_PERIOD, SnapshotScope, clean, continuingIndex, dayDate, daysInRange, detectPeriod, isAutoWorkDay, isCustomCode, isShiftCode, knownSourceDay, legendItems, markedKeys, monthDays, type LegendItem, monthRange, newIssues, realization, shiftDay, shiftsOverlap, vehicleLabel } from './schedule-utils';

@Injectable()
export class AssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  private requireTenant(): string {
    const tenantId = this.cls.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }

  /** Motoristas da escala: colaboradores ativos com função de motorista ou com acesso de motorista ao app. */
  /** Motoristas e, se [from]..[to] vier, qualquer colaborador com escala no período (ajudante, TST, administrativo...). */
  private drivers(from?: string, to?: string) {
    return this.prisma.employee.findMany({
      where: {
        isActive: true,
        OR: [
          { jobTitle: 'MOTORISTA' },
          { user: { role: { name: 'MOTORISTA' } } },
          { isRelief: true },
          ...(from && to ? [{ assignments: { some: { day: { gte: dayDate(from), lte: dayDate(to) } } } }] : []),
        ],
      },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, matricula: true, jobTitle: true, workScale: true, isRelief: true },
    });
  }

  /**
   * Quem pode cobrir um dia (desfalque ou reforço numa frente): todos os colaboradores ativos, com a situação no dia
   * (já escalado, e onde, ou de folga) e, para quem está de folga, se escalar no turno informado fica dentro da lei.
   */
  async candidates(day: string, start?: string | null, end?: string | null) {
    const from = shiftDay(monthRange(day).first, -7);
    const to = monthRange(day).last;
    const [people, rows] = await Promise.all([
      this.prisma.employee.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, matricula: true, jobTitle: true }, take: 500 }),
      this.prisma.assignment.findMany({
        where: { day: { gte: dayDate(from), lte: dayDate(to) } },
        select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, workFront: { select: { name: true } }, vehicle: { select: { plate: true, prefix: true } }, destinationName: true },
      }),
    ]);
    const byDriver = new Map<string, typeof rows>();
    for (const r of rows) byDriver.set(r.driverId, [...(byDriver.get(r.driverId) ?? []), r]);
    const result = people.map((p) => {
      const mine = byDriver.get(p.id) ?? [];
      const today = mine.find((r) => r.day.toISOString().slice(0, 10) === day);
      const usual = mine.map((r) => r.workFront?.name).filter(Boolean);
      const usualFront = usual.length ? usual.sort((a, b) => usual.filter((x) => x === b).length - usual.filter((x) => x === a).length)[0] ?? null : null;
      if (today) {
        return {
          ...p,
          usualFront,
          scheduled: { front: today.workFront?.name ?? null, vehicle: today.vehicle ? vehicleLabel(today.vehicle) : null, destination: today.destinationName, start: today.shiftStart, end: today.shiftEnd },
          legal: null,
        };
      }
      const current = new Map(mine.map((r) => {
        const d = r.day.toISOString().slice(0, 10);
        return [d, { day: d, start: r.shiftStart, end: r.shiftEnd }];
      }));
      const { errors, alerts } = newIssues(current, new Map([[day, { day, start: start ?? null, end: end ?? null }]]));
      return { ...p, usualFront, scheduled: null, legal: { errors: errors.map((i) => i.message), alerts: alerts.map((i) => i.message) } };
    });
    // De folga e dentro da lei primeiro; depois os com alerta, os fora da lei e, no fim, quem já está escalado.
    const rank = (c: (typeof result)[number]) => (c.scheduled ? 3 : c.legal?.errors.length ? 2 : c.legal?.alerts.length ? 1 : 0);
    return result.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pt-BR'));
  }

  /**
   * Tela da escala de um dia: os motoristas, os veículos e frentes para escolher, a escala gravada e, para cada
   * motorista, se ele já saiu (e com qual veículo), pelas rotas do dia no fuso da empresa.
   */
  async day(day: string) {
    const timeZone = dashboardTimeZone();
    const date = dayDate(day);
    const [drivers, vehicles, fronts, rows, legs] = await Promise.all([
      this.drivers(),
      this.prisma.vehicle.findMany({
        where: { isActive: true, fleet: { isActive: true } },
        orderBy: { plate: 'asc' },
        select: { id: true, plate: true, prefix: true, fleet: { select: { unitId: true } } },
      }),
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } }),
      this.prisma.assignment.findMany({ where: { day: date } }),
      // Rotas que começaram no dia (com folga de um dia para os dois lados; o filtro exato é pelo dia local).
      this.prisma.routeLeg.findMany({
        where: { startedAt: { gte: new Date(date.getTime() - DAY_MS), lt: new Date(date.getTime() + 2 * DAY_MS) } },
        orderBy: { startedAt: 'asc' },
        select: { driverId: true, vehicleId: true, startedAt: true },
      }),
    ]);
    const legsByDriver = new Map<string, { vehicleId: string; startedAt: Date }[]>();
    for (const leg of legs) {
      if (localDay(leg.startedAt, timeZone) !== day) continue;
      legsByDriver.set(leg.driverId, [...(legsByDriver.get(leg.driverId) ?? []), leg]);
    }
    const byDriver = new Map(rows.map((row) => [row.driverId, row]));
    return {
      day,
      today: localDay(new Date(), timeZone),
      vehicles: vehicles.map((v) => ({ id: v.id, label: vehicleLabel(v), unitId: v.fleet.unitId })),
      fronts,
      rows: drivers.map((driver) => {
        const row = byDriver.get(driver.id);
        return {
          driver,
          assignment: row
            ? { id: row.id, vehicleId: row.vehicleId, workFrontId: row.workFrontId, destinationName: row.destinationName, notes: row.notes, updatedByName: row.updatedByName, shiftStart: row.shiftStart, shiftEnd: row.shiftEnd, riskNote: row.riskNote, riskAcceptedBy: row.riskAcceptedBy }
            : null,
          realization: realization(row?.vehicleId ?? null, legsByDriver.get(driver.id) ?? []),
        };
      }),
    };
  }

  private async actorName(userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } });
    return user?.name ?? null;
  }


  /**
   * Veículos e frentes que ainda podem ir para a escala gerada (continuar, automática): só os ativos, e o veículo só
   * se ninguém mais já estiver com ele no dia. [take] reserva o veículo no dia para os próximos motoristas.
   */
  async usableRefs(days: string[]) {
    const [vehicles, fronts, used] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { isActive: true, fleet: { isActive: true } }, select: { id: true } }),
      this.prisma.workFront.findMany({ where: { isActive: true }, select: { id: true } }),
      this.prisma.assignment.findMany({
        where: { day: { gte: dayDate(days[0]), lte: dayDate(days[days.length - 1]) }, vehicleId: { not: null } },
        select: { day: true, vehicleId: true },
      }),
    ]);
    const activeVehicles = new Set(vehicles.map((v) => v.id));
    const activeFronts = new Set(fronts.map((f) => f.id));
    const busy = new Set(used.map((u) => `${u.day.toISOString().slice(0, 10)}|${u.vehicleId}`));
    return {
      take(day: string, vehicleId: string | null, workFrontId: string | null) {
        const free = !!vehicleId && activeVehicles.has(vehicleId) && !busy.has(`${day}|${vehicleId}`);
        if (free) busy.add(`${day}|${vehicleId}`);
        return { vehicleId: free ? vehicleId : null, workFrontId: workFrontId && activeFronts.has(workFrontId) ? workFrontId : null };
      },
      /** Libera o veículo do dia (a escala daquele dia vai ser regravada). */
      release(day: string, vehicleId: string) {
        busy.delete(`${day}|${vehicleId}`);
      },
    };
  }

  /** Escala gravada do motorista entre [from] e [to] (dia -> turno), para a conferência legal. */
  private async scheduleOf(driverId: string, from: string, to: string): Promise<Map<string, ScheduleDay>> {
    const rows = await this.prisma.assignment.findMany({
      where: { driverId, day: { gte: dayDate(from), lte: dayDate(to) } },
      select: { day: true, shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true },
    });
    return new Map(rows.map((r) => {
      const day = r.day.toISOString().slice(0, 10);
      return [day, { day, start: r.shiftStart, end: r.shiftEnd, breakStart: r.breakStart, breakEnd: r.breakEnd }];
    }));
  }

  /**
   * Conferência legal antes de gravar: escala que cria problema grave (ERRO) só passa se quem grava assumir o risco,
   * com justificativa. Sem isso, devolve 409 com cada problema, a lei, o que ela diz e as penalidades.
   */
  private async legalGate(driverId: string, changes: Map<string, ScheduleDay | null>, dto: { acceptRisk?: boolean; riskNote?: string | null }) {
    const days = [...changes.keys()].sort();
    const from = shiftDay(monthRange(days[0]).first, -7);
    const to = monthRange(days[days.length - 1]).last;
    const { errors, alerts } = newIssues(await this.scheduleOf(driverId, from, to), changes);
    if (errors.length && !dto.acceptRisk) {
      throw new ConflictException({
        statusCode: 409,
        code: 'LEGAL_RISK',
        message: 'Esta escala descumpre a legislação. Revise ou, se for mesmo necessário, assuma o risco com uma justificativa.',
        issues: [...errors, ...alerts],
        rules: rulesFor([...errors, ...alerts]),
      });
    }
    const note = clean(dto.riskNote, 500);
    if (errors.length && (!note || note.length < 10)) throw new BadRequestException('Para gravar fora da lei, escreva a justificativa (pelo menos 10 letras).');
    return { errors, alerts, riskNote: errors.length ? note : null };
  }

  /** Grava (ou apaga, se vier tudo vazio) a escala de um motorista num dia. A frente precisa ser do contrato do veículo. */
  async save(dto: SaveAssignmentDto, userId: string) {
    const tenantId = this.requireTenant();
    const driver = await this.prisma.employee.findFirst({ where: { id: dto.driverId, isActive: true }, select: { id: true } });
    if (!driver) throw new NotFoundException('Motorista não encontrado ou inativo.');
    const destinationName = clean(dto.destinationName, 120);
    const notes = clean(dto.notes, 300);
    const date = dayDate(dto.day);
    if (!dto.vehicleId && !dto.workFrontId && !destinationName && !notes && !dto.shiftStart && !dto.shiftEnd && !dto.code) {
      await this.prisma.assignment.deleteMany({ where: { day: date, driverId: driver.id } });
      return { removed: true };
    }
    const code = await this.workCode(dto.code);
    await this.refuseMarked(driver.id, [dto.day]);
    if (!dto.shiftStart !== !dto.shiftEnd) throw new BadRequestException('Informe o início e o fim do turno (ou deixe os dois vazios).');
    let unitId: string | null = null;
    if (dto.vehicleId) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id: dto.vehicleId, isActive: true }, select: { fleet: { select: { unitId: true } } } });
      if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
      unitId = vehicle.fleet.unitId;
    }
    if (dto.workFrontId) {
      const front = await this.prisma.workFront.findFirst({ where: { id: dto.workFrontId, isActive: true }, select: { unitId: true } });
      if (!front) throw new NotFoundException('Frente de trabalho não encontrada.');
      if (unitId && front.unitId !== unitId) throw new BadRequestException('A frente de trabalho é de outro contrato. Escolha uma frente do contrato do veículo.');
    }
    if (dto.vehicleId) {
      // O mesmo veículo não pode estar com dois motoristas ao mesmo tempo (dia e noite no mesmo veículo pode).
      const others = await this.prisma.assignment.findMany({
        where: { day: date, vehicleId: dto.vehicleId, driverId: { not: driver.id } },
        select: { shiftStart: true, shiftEnd: true, driver: { select: { name: true } } },
      });
      const clash = others.find((o) => shiftsOverlap({ start: o.shiftStart, end: o.shiftEnd }, { start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null }));
      if (clash) {
        const when = clash.shiftStart && clash.shiftEnd ? ` das ${clash.shiftStart} às ${clash.shiftEnd}` : '';
        throw new ConflictException(`Este veículo já está com ${clash.driver.name} nesse dia${when}. Escolha outro veículo ou outro horário.`);
      }
    }
    // Sem almoço no pedido (app): confere a lei com o almoço já gravado no dia.
    const keptBreak = dto.breakStart === undefined && dto.breakEnd === undefined
      ? await this.prisma.assignment.findFirst({ where: { driverId: driver.id, day: date }, select: { breakStart: true, breakEnd: true } })
      : null;
    const legal = await this.legalGate(
      driver.id,
      new Map([[dto.day, { day: dto.day, start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null, breakStart: dto.breakStart ?? keptBreak?.breakStart ?? null, breakEnd: dto.breakEnd ?? keptBreak?.breakEnd ?? null }]]),
      dto,
    );
    const actor = await this.actorName(userId);
    const data = {
      vehicleId: dto.vehicleId ?? null,
      workFrontId: dto.workFrontId ?? null,
      destinationName,
      notes,
      shiftStart: dto.shiftStart ?? null,
      shiftEnd: dto.shiftEnd ?? null,
      // Almoço: só muda quando o pedido traz o campo (o app não mexe no almoço; o portal manda vazio para apagar).
      ...(dto.breakStart !== undefined || dto.breakEnd !== undefined ? { breakStart: dto.breakStart ?? null, breakEnd: dto.breakEnd ?? null } : {}),
      riskAcceptedBy: legal.riskNote ? actor : null,
      riskAcceptedAt: legal.riskNote ? new Date() : null,
      riskNote: legal.riskNote,
      updatedByName: actor,
      code,
      // Ajuste à mão: a escala automática não refaz este dia.
      autoGenerated: false,
    };
    const saved = await this.prisma.assignment.upsert({
      where: { tenantId_day_driverId: { tenantId, day: date, driverId: driver.id } },
      create: { tenantId, day: date, driverId: driver.id, ...data },
      update: data,
    });
    return { ...saved, warnings: legal.alerts, riskAccepted: legal.errors };
  }

  async remove(id: string) {
    const row = await this.prisma.assignment.findFirst({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException('Escala não encontrada.');
    await this.prisma.assignment.delete({ where: { id: row.id } });
    return { ok: true };
  }

  /** Copia a escala de um dia para outro, só para os motoristas que ainda não têm escala no dia de destino. */
  async copy(dto: CopyAssignmentsDto, userId: string) {
    const tenantId = this.requireTenant();
    if (dto.from === dto.to) throw new BadRequestException('Escolha dias diferentes para copiar.');
    const [source, existing] = await Promise.all([
      this.prisma.assignment.findMany({ where: { day: dayDate(dto.from), driver: { isActive: true } } }),
      this.prisma.assignment.findMany({ where: { day: dayDate(dto.to) }, select: { driverId: true } }),
    ]);
    const marked = await markedKeys(this.prisma, null, dto.to, dto.to);
    const taken = new Set([...existing.map((row) => row.driverId), ...[...marked].map((k) => k.split('|')[0])]);
    // Copiar não pode criar escala fora da lei (ex.: o 7º dia seguido): esses motoristas ficam de fora, para ajustar à mão.
    const toCreate: typeof source = [];
    let blocked = 0;
    for (const row of source.filter((r) => !taken.has(r.driverId))) {
      const from = shiftDay(monthRange(dto.to).first, -7);
      const { errors } = newIssues(await this.scheduleOf(row.driverId, from, monthRange(dto.to).last), new Map([[dto.to, { day: dto.to, start: row.shiftStart, end: row.shiftEnd }]]));
      if (errors.length) blocked++;
      else toCreate.push(row);
    }
    if (toCreate.length) {
      const updatedByName = await this.actorName(userId);
      await this.prisma.assignment.createMany({
        data: toCreate.map((row) => ({
          tenantId,
          day: dayDate(dto.to),
          driverId: row.driverId,
          vehicleId: row.vehicleId,
          workFrontId: row.workFrontId,
          destinationName: row.destinationName,
          notes: row.notes,
          shiftStart: row.shiftStart,
          shiftEnd: row.shiftEnd,
          code: row.code,
          updatedByName,
        })),
        skipDuplicates: true,
      });
    }
    return { copied: toCreate.length, kept: source.length - toCreate.length - blocked, blocked };
  }

  /** Confere motorista, veículo e frente (do contrato do veículo). Usado no dia e no período. */
  private async checkRefs(driverId: string, vehicleId?: string | null, workFrontId?: string | null) {
    const driver = await this.prisma.employee.findFirst({ where: { id: driverId, isActive: true }, select: { id: true } });
    if (!driver) throw new NotFoundException('Motorista não encontrado ou inativo.');
    let unitId: string | null = null;
    if (vehicleId) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id: vehicleId, isActive: true }, select: { fleet: { select: { unitId: true } } } });
      if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
      unitId = vehicle.fleet.unitId;
    }
    if (workFrontId) {
      const front = await this.prisma.workFront.findFirst({ where: { id: workFrontId, isActive: true }, select: { unitId: true } });
      if (!front) throw new NotFoundException('Frente de trabalho não encontrada.');
      if (unitId && front.unitId !== unitId) throw new BadRequestException('A frente de trabalho é de outro contrato. Escolha uma frente do contrato do veículo.');
    }
    return driver.id;
  }

  /**
   * Dias de trabalho de um colaborador no mês, marcados um a um. Os dias da lista viram trabalho (os novos com o
   * horário, o veículo e a frente informados); os outros dias do período ficam de folga (a escala deles é apagada).
   * Dias com ausência marcada não mudam. Confere a lei com o mês como vai ficar, antes de gravar.
   */
  async setWorkDays(dto: WorkDaysDto, userId: string) {
    const tenantId = this.requireTenant();
    const from = dto.from && dto.from.startsWith(dto.month) ? dto.from : null;
    const period = monthDays(dto.month).filter((day) => !from || day >= from);
    if (!period.length) throw new BadRequestException('Nenhum dia do mês a partir dessa data.');
    const inPeriod = new Set(period);
    const outside = dto.workDays.filter((day) => !inPeriod.has(day));
    if (outside.length) throw new BadRequestException(`Dia fora do período: ${outside[0].slice(8, 10)}/${outside[0].slice(5, 7)}.`);
    const work = new Set(dto.workDays);
    if (!dto.shiftStart !== !dto.shiftEnd) throw new BadRequestException('Informe o início e o fim do turno (ou deixe os dois vazios).');
    if (!dto.breakStart !== !dto.breakEnd) throw new BadRequestException('Informe o início e o fim do almoço (ou deixe os dois vazios).');
    const driverId = await this.checkRefs(dto.driverId, dto.vehicleId, dto.workFrontId);
    const code = await this.workCode(dto.code);

    const [existing, marked] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { driverId, day: { in: period.map(dayDate) } },
        select: { day: true, shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true },
      }),
      markedKeys(this.prisma, [driverId], period[0], period[period.length - 1]),
    ]);
    const blocked = dto.workDays.filter((day) => marked.has(`${driverId}|${day}`)).sort();
    if (blocked.length) {
      throw new BadRequestException(`O dia ${blocked[0].slice(8, 10)}/${blocked[0].slice(5, 7)} tem ausência marcada (férias, atestado...). Tire a marca no dia antes de pôr trabalho.`);
    }
    const had = new Map(existing.map((row) => [row.day.toISOString().slice(0, 10), row]));
    const toCreate = [...work].filter((day) => !had.has(day)).sort();
    const toRemove = [...had.keys()].filter((day) => !work.has(day)).sort();
    const toUpdate = dto.applyToKept ? [...work].filter((day) => had.has(day)).sort() : [];
    if (toCreate.length && !dto.shiftStart) throw new BadRequestException('Informe o horário do turno para os dias novos de trabalho.');

    const shift = (day: string): ScheduleDay => ({ day, start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null, breakStart: dto.breakStart ?? null, breakEnd: dto.breakEnd ?? null });
    const changes = new Map<string, ScheduleDay | null>([
      ...toCreate.map((day) => [day, shift(day)] as const),
      ...toUpdate.filter(() => !!dto.shiftStart).map((day) => [day, shift(day)] as const),
      ...toRemove.map((day) => [day, null] as const),
    ]);
    if (!changes.size && !toUpdate.length) return { created: 0, updated: 0, removed: 0, warnings: [], riskAccepted: [] };

    const placed = [...toCreate, ...toUpdate];
    if (dto.vehicleId && placed.length) {
      // Mesmo veículo com outro motorista no mesmo horário: recusa e diz quais dias e com quem.
      const others = await this.prisma.assignment.findMany({
        where: { day: { in: placed.map(dayDate) }, vehicleId: dto.vehicleId, driverId: { not: driverId } },
        select: { day: true, shiftStart: true, shiftEnd: true, driver: { select: { name: true } } },
        orderBy: { day: 'asc' },
      });
      const clashes = others.filter((o) => shiftsOverlap({ start: o.shiftStart, end: o.shiftEnd }, { start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null }));
      if (clashes.length) {
        const list = clashes.slice(0, 5).map((c) => `${c.day.toISOString().slice(8, 10)}/${c.day.toISOString().slice(5, 7)} com ${c.driver.name}`);
        throw new ConflictException(`Este veículo já está com outro motorista no mesmo horário: ${list.join('; ')}${clashes.length > 5 ? ` e mais ${clashes.length - 5}` : ''}. Escolha outro veículo ou deixe sem veículo.`);
      }
    }

    const legal = changes.size ? await this.legalGate(driverId, changes, dto) : { errors: [], alerts: [], riskNote: null };
    const actor = await this.actorName(userId);
    const risk = { riskAcceptedBy: legal.riskNote ? actor : null, riskAcceptedAt: legal.riskNote ? new Date() : null, riskNote: legal.riskNote };
    const fields = {
      shiftStart: dto.shiftStart ?? null,
      shiftEnd: dto.shiftEnd ?? null,
      breakStart: dto.breakStart ?? null,
      breakEnd: dto.breakEnd ?? null,
      vehicleId: dto.vehicleId ?? null,
      workFrontId: dto.workFrontId ?? null,
      code,
    };
    await this.prisma.$transaction(async (tx) => {
      if (toRemove.length) await tx.assignment.deleteMany({ where: { driverId, day: { in: toRemove.map(dayDate) } } });
      if (toCreate.length) {
        await tx.assignment.createMany({ data: toCreate.map((day) => ({ tenantId, driverId, day: dayDate(day), ...fields, ...risk, updatedByName: actor })), skipDuplicates: true });
      }
      if (toUpdate.length) {
        // Dias que já tinham escala: o horário só muda se veio no pedido; veículo e frente, só se foram escolhidos.
        await tx.assignment.updateMany({
          where: { driverId, day: { in: toUpdate.map(dayDate) } },
          data: {
            ...(dto.shiftStart ? { shiftStart: fields.shiftStart, shiftEnd: fields.shiftEnd, breakStart: fields.breakStart, breakEnd: fields.breakEnd } : {}),
            ...(dto.vehicleId ? { vehicleId: dto.vehicleId } : {}),
            ...(dto.workFrontId ? { workFrontId: dto.workFrontId } : {}),
            ...(legal.riskNote ? risk : {}),
            code,
            updatedByName: actor,
          },
        });
      }
    }, { maxWait: 10_000, timeout: 20_000 });
    return { created: toCreate.length, updated: toUpdate.length, removed: toRemove.length, warnings: legal.alerts, riskAccepted: legal.errors };
  }

  /**
   * Escala de um motorista em vários dias (o mês, de segunda a sábado, por exemplo). Sem [overwrite], só preenche os
   * dias que ainda não têm escala; com [clear], apaga a escala desses dias.
   */
  async bulk(dto: BulkAssignmentDto, userId: string) {
    const tenantId = this.requireTenant();
    const days = daysInRange(dto.from, dto.to, dto.weekdays);
    if (dto.clear) {
      const driver = await this.prisma.employee.findFirst({ where: { id: dto.driverId }, select: { id: true } });
      if (!driver) throw new NotFoundException('Motorista não encontrado.');
      const removed = await this.prisma.assignment.deleteMany({ where: { driverId: driver.id, day: { in: days.map(dayDate) } } });
      return { saved: 0, kept: 0, removed: removed.count };
    }
    const destinationName = clean(dto.destinationName, 120);
    const notes = clean(dto.notes, 300);
    if (!dto.vehicleId && !dto.workFrontId && !destinationName && !notes && !dto.shiftStart) throw new BadRequestException('Escolha o turno, o veículo, a frente, o destino ou a observação.');
    if (!dto.shiftStart !== !dto.shiftEnd) throw new BadRequestException('Informe o início e o fim do turno (ou deixe os dois vazios).');
    const driverId = await this.checkRefs(dto.driverId, dto.vehicleId, dto.workFrontId);
    const code = await this.workCode(dto.code);
    const existing = await this.prisma.assignment.findMany({ where: { driverId, day: { in: days.map(dayDate) } }, select: { day: true } });
    const taken = new Set(existing.map((row) => row.day.toISOString().slice(0, 10)));
    // Dias com ausência marcada (férias, atestado...) ficam como estão, mesmo com [overwrite].
    const marked = days.length ? await markedKeys(this.prisma, [driverId], days[0], days[days.length - 1]) : new Set<string>();
    const target = (dto.overwrite ? days : days.filter((day) => !taken.has(day))).filter((day) => !marked.has(`${driverId}|${day}`));
    if (dto.vehicleId && target.length) {
      // Mesmo veículo com outro motorista no mesmo horário em algum dos dias: recusa e diz quais dias e com quem.
      const others = await this.prisma.assignment.findMany({
        where: { day: { in: target.map(dayDate) }, vehicleId: dto.vehicleId, driverId: { not: driverId } },
        select: { day: true, shiftStart: true, shiftEnd: true, driver: { select: { name: true } } },
        orderBy: { day: 'asc' },
      });
      const mine = { start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null };
      const clashes = others.filter((o) => shiftsOverlap({ start: o.shiftStart, end: o.shiftEnd }, mine));
      if (clashes.length) {
        const list = clashes.slice(0, 5).map((c) => `${c.day.toISOString().slice(8, 10)}/${c.day.toISOString().slice(5, 7)} com ${c.driver.name}${c.shiftStart && c.shiftEnd ? ` (${c.shiftStart}–${c.shiftEnd})` : ''}`);
        const more = clashes.length > 5 ? ` e mais ${clashes.length - 5}` : '';
        throw new ConflictException(`Este veículo já está com outro motorista no mesmo horário: ${list.join('; ')}${more}. Escolha outro veículo ou ajuste esses dias.`);
      }
    }
    const legal = target.length
      ? await this.legalGate(driverId, new Map(target.map((day) => [day, { day, start: dto.shiftStart ?? null, end: dto.shiftEnd ?? null, breakStart: dto.breakStart ?? null, breakEnd: dto.breakEnd ?? null }])), dto)
      : { errors: [], alerts: [], riskNote: null };
    const actor = await this.actorName(userId);
    const data = {
      vehicleId: dto.vehicleId ?? null,
      workFrontId: dto.workFrontId ?? null,
      destinationName,
      notes,
      shiftStart: dto.shiftStart ?? null,
      shiftEnd: dto.shiftEnd ?? null,
      // Almoço: só muda quando o pedido traz o campo (o app não mexe no almoço; o portal manda vazio para apagar).
      ...(dto.breakStart !== undefined || dto.breakEnd !== undefined ? { breakStart: dto.breakStart ?? null, breakEnd: dto.breakEnd ?? null } : {}),
      riskAcceptedBy: legal.riskNote ? actor : null,
      riskAcceptedAt: legal.riskNote ? new Date() : null,
      riskNote: legal.riskNote,
      updatedByName: actor,
      code,
    };
    await this.prisma.$transaction(async (tx) => {
      if (dto.overwrite && taken.size) await tx.assignment.deleteMany({ where: { driverId, day: { in: [...taken].map(dayDate) } } });
      if (target.length) await tx.assignment.createMany({ data: target.map((day) => ({ tenantId, driverId, day: dayDate(day), ...data })), skipDuplicates: true });
    }, { maxWait: 10_000, timeout: 20_000 });
    return { saved: target.length, kept: days.length - target.length, removed: 0, warnings: legal.alerts, riskAccepted: legal.errors };
  }

  /**
   * Visão do mês: para cada motorista, o turno e o veículo de cada dia com escala e a conferência legal do mês
   * (erros e alertas, com a lei de cada um).
   */
  async month(month: string) {
    const days = monthDays(month);
    const first = days[0];
    const last = days[days.length - 1];
    const [drivers, rows, vehicles, fronts, units, marks] = await Promise.all([
      this.drivers(first, last),
      this.prisma.assignment.findMany({
        where: { day: { gte: dayDate(shiftDay(first, -7)), lte: dayDate(last) } },
        select: {
          driverId: true,
          day: true,
          shiftStart: true,
          code: true,
          vehicleId: true,
          workFrontId: true,
          notes: true,
          shiftEnd: true,
          breakStart: true,
          breakEnd: true,
          riskNote: true,
          riskAcceptedBy: true,
          destinationName: true,
          workFront: { select: { name: true } },
          vehicle: { select: { plate: true, prefix: true } },
        },
      }),
      this.prisma.vehicle.findMany({
        where: { isActive: true, fleet: { isActive: true } },
        orderBy: { plate: 'asc' },
        select: { id: true, plate: true, prefix: true, fleet: { select: { unitId: true } } },
      }),
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } }),
      this.prisma.unit.findMany({ select: { id: true, name: true } }),
      // Ausências marcadas no mês (férias, atestado...).
      this.prisma.scheduleMark.findMany({ where: { day: { gte: dayDate(first), lte: dayDate(last) } }, select: { driverId: true, day: true, code: true, notes: true, updatedByName: true } }),
    ]);
    const markOf = new Map<string, Record<string, { code: string; notes: string | null; by: string | null }>>();
    for (const mk of marks) {
      const byDay = markOf.get(mk.driverId) ?? {};
      byDay[mk.day.toISOString().slice(0, 10)] = { code: mk.code, notes: mk.notes, by: mk.updatedByName };
      markOf.set(mk.driverId, byDay);
    }
    type Cell = { code: string | null; vehicle: string | null; vehicleId: string | null; front: string | null; workFrontId: string | null; destination: string | null; notes: string | null; start: string | null; end: string | null; breakStart: string | null; breakEnd: string | null; risk: string | null };
    const cells = new Map<string, Record<string, Cell>>();
    const schedule = new Map<string, ScheduleDay[]>();
    for (const row of rows) {
      const day = row.day.toISOString().slice(0, 10);
      schedule.set(row.driverId, [...(schedule.get(row.driverId) ?? []), { day, start: row.shiftStart, end: row.shiftEnd, breakStart: row.breakStart, breakEnd: row.breakEnd }]);
      if (day < first) continue;
      const byDay = cells.get(row.driverId) ?? {};
      byDay[day] = {
        code: row.code,
        vehicle: row.vehicle ? row.vehicle.prefix || row.vehicle.plate : null,
        vehicleId: row.vehicleId,
        workFrontId: row.workFrontId,
        notes: row.notes,
        front: row.workFront?.name ?? null,
        destination: row.destinationName,
        start: row.shiftStart,
        end: row.shiftEnd,
        breakStart: row.breakStart,
        breakEnd: row.breakEnd,
        risk: row.riskNote ? `${row.riskAcceptedBy ?? 'Alguém'}: ${row.riskNote}` : null,
      };
      cells.set(row.driverId, byDay);
    }
    // Domingos trabalhados nas 7 semanas antes da janela do mês (para contar a sequência sem folga no domingo).
    const olderSundays = await this.prisma.assignment.findMany({
      where: { day: { gte: dayDate(shiftDay(first, -56)), lt: dayDate(shiftDay(first, -7)) } },
      select: { driverId: true, day: true },
    });
    const sundayContext = new Map<string, string[]>();
    for (const r of olderSundays) {
      const day = r.day.toISOString().slice(0, 10);
      if (new Date(`${day}T12:00:00Z`).getUTCDay() !== 0) continue;
      sundayContext.set(r.driverId, [...(sundayContext.get(r.driverId) ?? []), day]);
    }
    const result = drivers.map((driver) => {
      const all = schedule.get(driver.id) ?? [];
      const issues = all.length ? checkSchedule(all.filter((e) => e.day >= first), first, last, all.filter((e) => e.day < first)) : [];
      // Muitas semanas sem folga no domingo (escala de revezamento: pelo menos 1 a cada 7 semanas).
      if (all.length) issues.push(...sundayStreakIssues([...all.map((e) => e.day), ...(sundayContext.get(driver.id) ?? [])], first, last));
      // Ritmo diferente da escala cadastrada (ex.: 5 dias seguidos numa 4x2): alerta para arrumar a bagunça.
      if (all.length && !driver.isRelief) {
        issues.push(...scaleRhythmIssues(driver.workScale, all.filter((e) => e.day >= first).map((e) => e.day), first, last, all.filter((e) => e.day < first).map((e) => e.day)));
      }
      return { driver, days: cells.get(driver.id) ?? {}, marks: markOf.get(driver.id) ?? {}, issues };
    });
    const used = result.flatMap((r) => r.issues);
    return {
      month,
      days,
      rows: result,
      rules: rulesFor(used),
      // Para editar a grade direto: veículos e frentes que o gestor pode escolher.
      vehicles: vehicles.map((v) => ({ id: v.id, label: vehicleLabel(v), unitId: v.fleet.unitId })),
      fronts,
      // Nome de cada contrato, para agrupar a grade como na planilha (contrato e escala).
      units,
      // Escalas que o gestor pode escolher e o limite legal de horas do mês (44/42/40 h por semana, conforme a data).
      scales: WORK_SCALES,
      monthLimit: monthLimit(days),
      // Legenda editada pela empresa (as siglas que não estão aqui usam o texto padrão).
      legend: await this.legendList(),
    };
  }

  /**
   * Continua a escala do mês anterior: para cada motorista com escala no mês anterior, repete o ciclo dele (5x1,
   * 1x1, semana...) sem quebrar a contagem, só nos dias ainda vazios. Quem ficaria fora da lei fica de fora.
   */
  async continueMonth(dto: ContinueMonthDto, userId: string) {
    const tenantId = this.requireTenant();
    const note = clean(dto.riskNote, 500);
    if (dto.acceptRisk && (!note || note.length < 10)) throw new BadRequestException('Para continuar fora da lei, escreva a justificativa (pelo menos 10 letras).');
    const only = dto.driverIds?.length ? new Set(dto.driverIds) : null;
    const days = monthDays(dto.month);
    const [y, m] = dto.month.split('-').map(Number);
    const prevMonth = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    const prevDays = monthDays(prevMonth);
    const last = prevDays[prevDays.length - 1];
    const [prevRows, current, people, prevMarks] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { day: { gte: dayDate(prevDays[0]), lte: dayDate(last) }, driver: { isActive: true } },
        select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, vehicleId: true, workFrontId: true, destinationName: true },
      }),
      this.prisma.assignment.findMany({ where: { day: { gte: dayDate(days[0]), lte: dayDate(days[days.length - 1]) } }, select: { driverId: true, day: true } }),
      this.prisma.employee.findMany({ where: { isActive: true }, select: { id: true, name: true, workScale: true } }),
      // Ausências do mês anterior (férias, atestado...): não são folga da escala; o ciclo passa por cima delas.
      markedKeys(this.prisma, null, prevDays[0], last),
    ]);
    const absentPrev = new Map<string, Set<string>>();
    for (const key of prevMarks) {
      const [driverId, day] = key.split('|');
      absentPrev.set(driverId, (absentPrev.get(driverId) ?? new Set()).add(day));
    }
    const refs = await this.usableRefs(days);
    const byDriver = new Map<string, Map<string, PatternDay>>();
    for (const r of prevRows) {
      const map = byDriver.get(r.driverId) ?? new Map<string, PatternDay>();
      map.set(r.day.toISOString().slice(0, 10), { start: r.shiftStart, end: r.shiftEnd, vehicleId: r.vehicleId, workFrontId: r.workFrontId, destinationName: r.destinationName });
      byDriver.set(r.driverId, map);
    }
    // Dias já com escala ou com ausência marcada ficam como estão.
    const taken = new Set([...current.map((r) => `${r.driverId}|${r.day.toISOString().slice(0, 10)}`), ...(await markedKeys(this.prisma, null, days[0], days[days.length - 1]))]);
    const person = new Map(people.map((p) => [p.id, p]));
    const actor = await this.actorName(userId);
    let filled = 0;
    const done: string[] = [];
    const blocked: { id: string; name: string; issues: Issue[] }[] = [];
    const offScale: { id: string; name: string; scale: string }[] = [];
    for (const [driverId, pattern] of byDriver) {
      const who = person.get(driverId);
      if (!who || (only && !only.has(driverId))) continue;
      const absent = absentPrev.get(driverId) ?? new Set<string>();
      const detected = detectPeriod(prevDays, pattern, absent);
      const registered = SCALE_PERIOD[who.workScale ?? ''];
      // O mês anterior não segue a escala cadastrada (ex.: ritmo de 5x2 numa 4x2): copiar espalharia a bagunça.
      if (registered && detected && detected !== registered) {
        offScale.push({ id: driverId, name: who.name, scale: who.workScale! });
        continue;
      }
      const period = detected ?? registered ?? 7;
      const target = days
        .filter((d) => !taken.has(`${driverId}|${d}`))
        .map((d) => {
          const source = knownSourceDay(d, last, period, absent, prevDays[0]);
          return { day: d, from: source ? pattern.get(source) ?? null : null };
        })
        .filter((t): t is { day: string; from: NonNullable<PatternDay> } => !!t.from);
      if (!target.length) continue;
      const { errors } = newIssues(
        await this.scheduleOf(driverId, shiftDay(days[0], -7), days[days.length - 1]),
        new Map(target.map((t) => [t.day, { day: t.day, start: t.from.start, end: t.from.end }])),
      );
      if (errors.length && !dto.acceptRisk) {
        blocked.push({ id: driverId, name: who.name, issues: errors });
        continue;
      }
      const risk = errors.length ? { riskAcceptedBy: actor, riskAcceptedAt: new Date(), riskNote: note } : {};
      await this.prisma.assignment.createMany({
        data: target.map((t) => ({ tenantId, driverId, day: dayDate(t.day), shiftStart: t.from.start, shiftEnd: t.from.end, ...refs.take(t.day, t.from.vehicleId, t.from.workFrontId), destinationName: t.from.destinationName, updatedByName: actor, ...risk })),
        skipDuplicates: true,
      });
      filled += target.length;
      done.push(who.name);
    }
    return { month: dto.month, from: prevMonth, drivers: done.length, days: filled, blocked, offScale, rules: rulesFor(blocked.flatMap((b) => b.issues)) };
  }

  /**
   * Gera a escala do mês automaticamente para os motoristas escolhidos, pela escala de cada um (ou a padrão).
   * As folgas seguem o padrão da escala e continuam a sequência do mês anterior. Com [replace], refaz o mês de quem
   * já tem dias (de hoje em diante: dias passados não mudam), apagando o que não é do padrão; sem ele, só preenche os
   * dias vazios. Turno, veículo e frente: os escolhidos, senão os do dia que já estava na escala ou do último dia antes.
   * Quem ficaria fora da lei fica de fora (nada muda para ele), a menos que o risco seja assumido.
   */
  /** Linhas da escala dentro de uma cópia ([scope]). */
  private scopeWhere(scope: SnapshotScope) {
    return {
      driverId: { in: scope.driverIds },
      day: { gte: dayDate(scope.from), lte: dayDate(scope.to) },
      ...(scope.workFrontId ? { workFrontId: scope.workFrontId } : {}),
    };
  }

  /** Guarda a escala de [scope] antes de mudar (limpar, gerar ou restaurar). */
  private async takeSnapshot(month: string, reason: 'LIMPAR' | 'GERAR' | 'RESTAURAR', label: string, scope: SnapshotScope, actor: string | null) {
    const tenantId = this.requireTenant();
    const rows = scope.driverIds.length
      ? await this.prisma.assignment.findMany({
          where: this.scopeWhere(scope),
          select: { day: true, driverId: true, vehicleId: true, workFrontId: true, destinationName: true, notes: true, shiftStart: true, shiftEnd: true, breakStart: true, breakEnd: true, riskAcceptedBy: true, riskAcceptedAt: true, riskNote: true, updatedByName: true, autoGenerated: true, code: true },
        })
      : [];
    const data = rows.map((r) => ({ ...r, day: r.day.toISOString().slice(0, 10), riskAcceptedAt: r.riskAcceptedAt?.toISOString() ?? null }));
    const saved = await this.prisma.scheduleSnapshot.create({
      data: { tenantId, month, reason, label, scope: scope as never, rows: data as never, rowCount: data.length, createdByName: actor },
      select: { id: true },
    });
    const old = await this.prisma.scheduleSnapshot.findMany({ where: { month }, orderBy: { createdAt: 'desc' }, skip: MAX_SNAPSHOTS, select: { id: true } });
    if (old.length) await this.prisma.scheduleSnapshot.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    return saved.id;
  }

  /** Limpa a escala do mês a partir do dia (toda ou só da frente), guardando uma cópia para restaurar. */
  async clearMonth(dto: ClearScheduleDto, userId: string) {
    const days = monthDays(dto.month);
    const lastDay = days[days.length - 1];
    const today = localDay(new Date(), dashboardTimeZone());
    let from = dto.from ?? (today > days[0] ? today : days[0]);
    if (from < days[0]) from = days[0];
    if (from > lastDay) throw new BadRequestException('Este mês já passou: a escala dele não é apagada.');
    const front = dto.workFrontId ? await this.prisma.workFront.findFirst({ where: { id: dto.workFrontId }, select: { id: true, name: true } }) : null;
    if (dto.workFrontId && !front) throw new NotFoundException('Frente de trabalho não encontrada.');
    const where = { day: { gte: dayDate(from), lte: dayDate(lastDay) }, ...(front ? { workFrontId: front.id } : {}) };
    const drivers = await this.prisma.assignment.findMany({ where, distinct: ['driverId'], select: { driverId: true } });
    if (!drivers.length) return { removed: 0, snapshotId: null };
    const actor = await this.actorName(userId);
    const scope: SnapshotScope = { from, to: lastDay, driverIds: drivers.map((d) => d.driverId), workFrontId: front?.id ?? null };
    const fmt = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const snapshotId = await this.takeSnapshot(dto.month, 'LIMPAR', `Antes de limpar ${front ? `a frente ${front.name}` : 'a escala'} de ${fmt(from)} a ${fmt(lastDay)}`, scope, actor);
    const { count } = await this.prisma.assignment.deleteMany({ where: this.scopeWhere(scope) });
    return { removed: count, snapshotId };
  }

  /** Cópias guardadas do mês (as mais recentes primeiro). */
  async snapshots(month: string) {
    return this.prisma.scheduleSnapshot.findMany({
      where: { month },
      orderBy: { createdAt: 'desc' },
      select: { id: true, reason: true, label: true, rowCount: true, createdByName: true, createdAt: true, restoredAt: true },
    });
  }

  /** Volta a escala de uma cópia: guarda a atual (para poder desfazer), apaga o que a cópia cobre e recria as linhas. */
  async restoreSnapshot(id: string, userId: string) {
    const tenantId = this.requireTenant();
    const snap = await this.prisma.scheduleSnapshot.findFirst({ where: { id } });
    if (!snap) throw new NotFoundException('Cópia da escala não encontrada.');
    const scope = snap.scope as unknown as SnapshotScope;
    type Row = { day: string; driverId: string; vehicleId: string | null; workFrontId: string | null; destinationName: string | null; notes: string | null; shiftStart: string | null; shiftEnd: string | null; breakStart?: string | null; breakEnd?: string | null; riskAcceptedBy: string | null; riskAcceptedAt: string | null; riskNote: string | null; updatedByName: string | null; autoGenerated: boolean; code?: string | null };
    const rows = snap.rows as unknown as Row[];
    // Só volta o que ainda existe: colaborador ativo; veículo e frente apagados ficam vazios.
    const [drivers, vehicles, fronts] = await Promise.all([
      this.prisma.employee.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.driverId))] }, isActive: true }, select: { id: true } }),
      this.prisma.vehicle.findMany({ where: { id: { in: rows.map((r) => r.vehicleId).filter((v): v is string => !!v) } }, select: { id: true } }),
      this.prisma.workFront.findMany({ where: { id: { in: rows.map((r) => r.workFrontId).filter((v): v is string => !!v) } }, select: { id: true } }),
    ]);
    const okDriver = new Set(drivers.map((d) => d.id));
    const okVehicle = new Set(vehicles.map((v) => v.id));
    const okFront = new Set(fronts.map((f) => f.id));
    const actor = await this.actorName(userId);
    await this.takeSnapshot(snap.month, 'RESTAURAR', `Antes de restaurar: ${snap.label.replace(/^Antes de /, '')}`, scope, actor);
    const marked = await markedKeys(this.prisma, [...okDriver], scope.from, scope.to);
    const data = rows
      .filter((r) => okDriver.has(r.driverId) && !marked.has(`${r.driverId}|${r.day}`))
      .map((r) => ({
        ...r,
        tenantId,
        day: dayDate(r.day),
        riskAcceptedAt: r.riskAcceptedAt ? new Date(r.riskAcceptedAt) : null,
        vehicleId: r.vehicleId && okVehicle.has(r.vehicleId) ? r.vehicleId : null,
        workFrontId: r.workFrontId && okFront.has(r.workFrontId) ? r.workFrontId : null,
      }));
    const [removed, created] = await this.prisma.$transaction([
      this.prisma.assignment.deleteMany({ where: this.scopeWhere(scope) }),
      this.prisma.assignment.createMany({ data, skipDuplicates: true }),
      this.prisma.scheduleSnapshot.update({ where: { id: snap.id }, data: { restoredAt: new Date() } }),
    ]);
    return { removed: removed.count, restored: created.count, skipped: rows.length - data.length };
  }

  /**
   * Escala do mês por cobertura (operação 24 h): cada turno com a quantidade de pessoas pedida todos os dias,
   * folgas espalhadas, folguistas nos buracos. Sem [confirm] devolve a prévia; com ele grava (só a equipe escolhida,
   * e mantém os dias ajustados à mão se [keepManual]).
   */
  async planMonth(dto: PlanMonthDto, userId: string) {
    const tenantId = this.requireTenant();
    const useShifts = !!dto.shifts?.length;
    const letters = (dto.shifts ?? []).map((s) => s.key);
    if (new Set(letters).size !== letters.length) throw new BadRequestException('Há turnos repetidos.');
    // Frentes da escala: o folguista circula entre elas, cobrindo a folga de quem estiver de folga no dia.
    const frontIds = [...new Set(dto.workFrontIds?.length ? dto.workFrontIds : dto.workFrontId ? [dto.workFrontId] : [])];
    if (!frontIds.length) throw new BadRequestException('Escolha pelo menos uma frente de trabalho.');
    const frontOf = (m: PlanMemberDto) => m.workFrontId ?? (frontIds.length === 1 ? frontIds[0] : null);
    for (const m of dto.members) {
      if (useShifts && !letters.includes(m.shiftKey ?? '')) throw new BadRequestException('Pessoa em um turno que não existe.');
      if (!useShifts && (!m.start || !m.end)) throw new BadRequestException('Informe o horário de início e de fim de cada pessoa.');
      if (!!m.breakStart !== !!m.breakEnd) throw new BadRequestException('Informe o início e o fim do almoço (ou deixe os dois vazios).');
      if (!parseScale(m.scale)) throw new BadRequestException(`Escala ${m.scale} não serve: use uma com 2 folgas ou mais (4x2, 5x2, 6x2...).`);
      const f = frontOf(m);
      if (!f || !frontIds.includes(f)) throw new BadRequestException('Escolha a frente de cada pessoa da equipe.');
    }
    const reliefIds = [...new Set(dto.reliefIds ?? [])];
    const memberIds = dto.members.map((m) => m.driverId);
    if (new Set(memberIds).size !== memberIds.length) throw new BadRequestException('Pessoa repetida na equipe.');
    if (reliefIds.some((id) => memberIds.includes(id))) throw new BadRequestException('Quem é folguista não pode estar também com turno fixo.');
    const note = clean(dto.riskNote, 500);
    if (dto.confirm && dto.acceptRisk && (!note || note.length < 10)) throw new BadRequestException('Para gravar fora da lei, escreva a justificativa (pelo menos 10 letras).');

    const days = monthDays(dto.month);
    const lastDay = days[days.length - 1];
    const today = localDay(new Date(), dashboardTimeZone());
    let from = dto.from ?? (today > days[0] ? today : days[0]);
    if (from < days[0]) from = days[0];
    if (from > lastDay) throw new BadRequestException('Este mês já passou: escolha um mês atual ou futuro.');
    const range = days.filter((d) => d >= from);
    const ids = [...memberIds, ...reliefIds];
    const [people, fronts, before, inRange] = await Promise.all([
      this.prisma.employee.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, name: true, workScale: true } }),
      this.prisma.workFront.findMany({ where: { id: { in: frontIds }, isActive: true }, select: { id: true, name: true, unitId: true } }),
      this.prisma.assignment.findMany({
        where: { driverId: { in: ids }, day: { gte: dayDate(shiftDay(from, -14)), lt: dayDate(from) } },
        orderBy: { day: 'asc' },
        select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, vehicleId: true, destinationName: true, workFrontId: true },
      }),
      this.prisma.assignment.findMany({
        where: { driverId: { in: ids }, day: { gte: dayDate(from), lte: dayDate(lastDay) } },
        select: { driverId: true, day: true, shiftStart: true, shiftEnd: true, vehicleId: true, workFrontId: true, autoGenerated: true },
      }),
    ]);
    // Domingos seguidos trabalhados nas 8 semanas antes do início: quem está devendo domingo de folga tem prioridade.
    const recent = await this.prisma.assignment.findMany({
      where: { driverId: { in: ids }, day: { gte: dayDate(shiftDay(from, -56)), lt: dayDate(from) } },
      select: { driverId: true, day: true },
    });
    const debtOf = new Map(ids.map((id) => [id, sundayDebtOf(new Set(recent.filter((r) => r.driverId === id).map((r) => r.day.toISOString().slice(0, 10))), from)]));
    if (people.length !== ids.length) throw new NotFoundException('Colaborador não encontrado ou inativo.');
    if (fronts.length !== frontIds.length) throw new NotFoundException('Frente de trabalho não encontrada.');
    const frontById = new Map(fronts.map((f) => [f.id, f]));
    const ordered = frontIds.map((id) => frontById.get(id)!);
    const names = new Map(people.map((p) => [p.id, p.name]));
    const keepManual = dto.keepManual ?? false;

    // Cada turno de cada frente vira uma vaga do plano: "frente|A". O folguista pode pegar qualquer uma.
    const slotKey = (frontId: string, letter: string) => `${frontId}|${letter}`;
    // Postos: os turnos informados em cada frente ou, sem turnos, cada horário cadastrado nas pessoas da frente
    // (uma vaga por pessoa fixa nele; na folga dela, o folguista cobre aquele horário).
    const hoursKey = (m: { start?: string | null; end?: string | null }) => `${m.start}-${m.end}`;
    const memberSlot = (m: PlanMemberDto) => slotKey(frontOf(m)!, useShifts ? m.shiftKey! : hoursKey(m));
    const slots = useShifts
      ? ordered.flatMap((f, fi) => dto.shifts!.map((s) => ({ ...s, key: slotKey(f.id, s.key), letter: s.key, frontId: f.id, frontName: f.name, frontIndex: fi })))
      : ordered.flatMap((f, fi) => {
          const groups = new Map<string, PlanMemberDto[]>();
          for (const m of dto.members) if (frontOf(m) === f.id) groups.set(hoursKey(m), [...(groups.get(hoursKey(m)) ?? []), m]);
          return [...groups.entries()]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([hours, list]) => ({
              key: slotKey(f.id, hours),
              letter: `${list[0].start}–${list[0].end}`,
              start: list[0].start!,
              end: list[0].end!,
              need: list.length,
              breakStart: list[0].breakStart ?? null,
              breakEnd: list[0].breakEnd ?? null,
              frontId: f.id,
              frontName: f.name,
              frontIndex: fi,
            }));
        });
    const slotOf = new Map(slots.map((s) => [s.key, s]));
    const slotByStart = (frontId: string | null, start: string | null) => (frontId ? slots.find((s) => s.frontId === frontId && s.start === start)?.key ?? null : null);

    const day10 = (d: Date) => d.toISOString().slice(0, 10);
    const worked = (r: { day: Date; shiftStart: string | null; shiftEnd: string | null }) => ({ day: day10(r.day), start: r.shiftStart ?? '07:00', end: r.shiftEnd ?? '16:00' });
    const historyOf = (id: string) => before.filter((r) => r.driverId === id).map(worked);
    // Dias que ficam como estão: os do folguista em outras frentes (ele está ocupado lá) e, se pedido, os ajustados à mão.
    // Fixo: passa a trabalhar na frente escolhida, então todos os dias dele são refeitos (menos os ajustados à mão,
    // se pedido). Folguista: circula entre frentes, então os dias dele em outras frentes ficam como estão.
    const reliefSet = new Set(reliefIds);
    const isKept = (r: (typeof inRange)[number]) =>
      reliefSet.has(r.driverId) && r.workFrontId && !frontIds.includes(r.workFrontId) ? true : keepManual && !r.autoGenerated;
    const lockedOf = (id: string) =>
      inRange.filter((r) => r.driverId === id && isKept(r)).map((r) => ({ ...worked(r), key: frontIds.includes(r.workFrontId ?? '') ? slotByStart(r.workFrontId, r.shiftStart) : null }));

    const plan = planCoverage({
      days: range,
      shifts: slots,
      people: dto.members.map((m) => ({ id: m.driverId, scale: m.scale.toUpperCase(), shiftKey: memberSlot(m), start: m.start, end: m.end, breakStart: m.breakStart ?? null, breakEnd: m.breakEnd ?? null, history: historyOf(m.driverId), locked: lockedOf(m.driverId), sundayDebt: debtOf.get(m.driverId) ?? 0 })),
      reliefs: reliefIds.map((id) => ({ id, history: historyOf(id), locked: lockedOf(id), scale: people.find((p) => p.id === id)?.workScale ?? null, sundayDebt: debtOf.get(id) ?? 0 })),
    });

    // Conferência legal de cada pessoa com o mês novo (inclusive os dias que ficam).
    const issues: { id: string; name: string; errors: Issue[] }[] = [];
    const changesOf = new Map<string, Map<string, (ScheduleDay & { frontId: string }) | null>>();
    for (const id of ids) {
      const changes = new Map<string, (ScheduleDay & { frontId: string }) | null>();
      const locked = new Set(lockedOf(id).map((w) => w.day));
      for (const r of inRange) if (r.driverId === id && !locked.has(day10(r.day))) changes.set(day10(r.day), null);
      for (const e of plan.entries) {
        if (e.driverId === id) changes.set(e.day, { day: e.day, start: e.start, end: e.end, breakStart: e.breakStart ?? null, breakEnd: e.breakEnd ?? null, frontId: slotOf.get(e.shiftKey)!.frontId });
      }
      changesOf.set(id, changes);
      if (!changes.size) continue;
      const { errors } = newIssues(await this.scheduleOf(id, shiftDay(days[0], -7), lastDay), changes);
      if (errors.length) issues.push({ id, name: names.get(id) ?? '', errors });
    }

    type PreviewCell = { shiftKey: string | null; letter: string | null; front: string | null; start: string; end: string; breakStart?: string | null; breakEnd?: string | null; locked: boolean };
    const rows = ids.map((id) => {
      const member = dto.members.find((m) => m.driverId === id);
      const cells: Record<string, PreviewCell> = {};
      for (const r of inRange) {
        if (r.driverId !== id || !isKept(r)) continue;
        const key = frontIds.includes(r.workFrontId ?? '') ? slotByStart(r.workFrontId, r.shiftStart) : null;
        const outside = r.workFrontId && !frontIds.includes(r.workFrontId);
        cells[day10(r.day)] = { shiftKey: key, letter: key ? slotOf.get(key)!.letter : null, front: outside ? 'outra frente' : frontById.get(r.workFrontId ?? '')?.name ?? null, ...worked(r), locked: true };
      }
      for (const e of plan.entries) {
        if (e.driverId !== id) continue;
        const slot = slotOf.get(e.shiftKey)!;
        cells[e.day] = { shiftKey: e.shiftKey, letter: slot.letter, front: slot.frontName, start: e.start, end: e.end, breakStart: e.breakStart ?? null, breakEnd: e.breakEnd ?? null, locked: false };
      }
      const sundays = range.filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0);
      const sundaysOff = sundays.filter((d) => !cells[d]).length;
      // Quem vinha sem folga no domingo: com quantos domingos seguidos chegou e se o primeiro domingo é de folga.
      const sundayDebt = debtOf.get(id) ?? 0;
      const firstSundayOff = sundays.length ? !cells[sundays[0]] : null;
      return {
        id,
        name: names.get(id) ?? '',
        relief: !member,
        shiftKey: member ? memberSlot(member) : null,
        front: member ? frontById.get(frontOf(member)!)?.name ?? null : null,
        scale: member?.scale.toUpperCase() ?? null,
        workDays: Object.keys(cells).length,
        sundaysOff,
        sundayDebt,
        firstSundayOff,
        cells,
      };
    });
    const preview = {
      month: dto.month,
      from,
      to: lastDay,
      days: range,
      fronts: ordered.map((f) => ({ id: f.id, name: f.name })),
      shifts: slots.map((s) => ({ key: s.key, letter: s.letter, front: s.frontName, frontIndex: s.frontIndex, start: s.start, end: s.end, need: s.need })),
      rows,
      coverage: plan.coverage,
      gaps: plan.gaps.map((g) => ({ ...g, front: slotOf.get(g.shiftKey)!.frontName, letter: slotOf.get(g.shiftKey)!.letter })),
      critical: plan.gaps.length > 0,
      extraReliefNeeded: plan.extraReliefNeeded,
      issues,
      rules: rulesFor(issues.flatMap((i) => i.errors)),
    };
    if (!dto.confirm) return { saved: false, ...preview };
    if (issues.length && !dto.acceptRisk) {
      throw new ConflictException({
        statusCode: 409,
        code: 'LEGAL_RISK',
        message: 'A escala gerada descumpre a legislação para algumas pessoas. Revise ou assuma o risco com uma justificativa.',
        issues: issues.flatMap((i) => i.errors.map((e) => ({ ...e, message: `${i.name}: ${e.message}` }))),
        rules: preview.rules,
      });
    }

    const actor = await this.actorName(userId);
    // Cópia antes de gravar: "Restaurar escala" desfaz a geração.
    await this.takeSnapshot(dto.month, 'GERAR', `Antes da escala automática (${ordered.map((f) => f.name).join(', ')}) de ${from.slice(8, 10)}/${from.slice(5, 7)} em diante`, { from, to: lastDay, driverIds: ids }, actor);
    const refs = await this.usableRefs(days);
    const unitVehicles = new Map<string, Set<string>>();
    for (const unitId of new Set(ordered.map((f) => f.unitId))) {
      unitVehicles.set(unitId, new Set((await this.prisma.vehicle.findMany({ where: { fleet: { unitId } }, select: { id: true } })).map((v) => v.id)));
    }
    const risky = new Set(issues.map((i) => i.id));
    // Dias com ausência marcada (férias, atestado...) não recebem turno.
    const marked = await markedKeys(this.prisma, ids, from, lastDay);
    let written = 0;
    for (const id of ids) {
      const changes = changesOf.get(id)!;
      if (!changes.size) continue;
      const last = [...before].reverse().find((r) => r.driverId === id);
      const drop = [...changes.keys()];
      for (const r of inRange) if (r.driverId === id && r.vehicleId && drop.includes(day10(r.day))) refs.release(day10(r.day), r.vehicleId);
      const risk = risky.has(id) ? { riskAcceptedBy: actor, riskAcceptedAt: new Date(), riskNote: note } : {};
      const data = [...changes.values()]
        .filter((e): e is ScheduleDay & { frontId: string } => !!e && !marked.has(`${id}|${e.day}`))
        .map((e) => {
          const front = frontById.get(e.frontId)!;
          // Veículo do último dia só se for do contrato da frente do dia.
          const wanted = last?.vehicleId && unitVehicles.get(front.unitId)?.has(last.vehicleId) ? last.vehicleId : null;
          return {
            tenantId,
            driverId: id,
            day: dayDate(e.day),
            shiftStart: e.start,
            shiftEnd: e.end,
            breakStart: e.breakStart ?? null,
            breakEnd: e.breakEnd ?? null,
            ...refs.take(e.day, wanted, front.id),
            destinationName: last?.workFrontId === front.id ? last.destinationName ?? null : null,
            updatedByName: actor,
            autoGenerated: true,
            ...risk,
          };
        });
      await this.prisma.$transaction([
        this.prisma.assignment.deleteMany({ where: { driverId: id, day: { in: drop.map(dayDate) } } }),
        this.prisma.assignment.createMany({ data, skipDuplicates: true }),
      ]);
      written += data.length;
    }
    // A escala escolhida fica no cadastro (a próxima vez já vem preenchida).
    for (const m of dto.members) await this.prisma.employee.updateMany({ where: { id: m.driverId }, data: { workScale: m.scale.toUpperCase() } });
    return { saved: true, written, ...preview };
  }

  async autoSchedule(dto: AutoScheduleDto, userId: string) {
    const tenantId = this.requireTenant();
    const note = clean(dto.riskNote, 500);
    if (dto.acceptRisk && (!note || note.length < 10)) throw new BadRequestException('Para gravar fora da lei, escreva a justificativa (pelo menos 10 letras).');
    const fallback = (dto.defaultScale ?? '5X2').toUpperCase();
    if (!CYCLES[fallback]) throw new BadRequestException('Escala padrão desconhecida.');
    const spread = dto.spread ?? true;
    const days = monthDays(dto.month);
    const lastDay = days[days.length - 1];
    // Refazer começa hoje (no mês atual) ou no dia 1 (mês futuro). Mês que já passou não é refeito.
    const today = localDay(new Date(), dashboardTimeZone());
    const from = dto.replace ? (today > days[0] ? today : days[0]) : days[0];
    if (dto.replace && from > lastDay) throw new BadRequestException('Este mês já passou: a escala dele não é refeita.');
    const range = days.filter((d) => d >= from);
    // Ausências marcadas (férias, atestado...): a escala automática não escala ninguém nesses dias.
    const marked = range.length ? await markedKeys(this.prisma, null, range[0], range[range.length - 1]) : new Set<string>();
    const [people, existing] = await Promise.all([
      this.prisma.employee.findMany({ where: { id: { in: dto.driverIds }, isActive: true, isRelief: false }, orderBy: { name: 'asc' }, select: { id: true, name: true, workScale: true } }),
      this.prisma.assignment.findMany({
        where: { driverId: { in: dto.driverIds }, day: { gte: dayDate(days[0]), lte: dayDate(lastDay) } },
        select: { driverId: true, day: true, vehicleId: true, workFrontId: true, destinationName: true, shiftStart: true, shiftEnd: true },
      }),
    ]);
    const mine = new Map<string, Map<string, (typeof existing)[number]>>();
    for (const row of existing) {
      const map = mine.get(row.driverId) ?? new Map();
      map.set(row.day.toISOString().slice(0, 10), row);
      mine.set(row.driverId, map);
    }
    const refs = await this.usableRefs(days);
    const actor = await this.actorName(userId);
    const front = dto.workFrontId ? await this.prisma.workFront.findFirst({ where: { id: dto.workFrontId, isActive: true }, select: { id: true, unitId: true } }) : null;
    if (dto.workFrontId && !front) throw new NotFoundException('Frente de trabalho não encontrada.');
    const frontVehicles = front ? new Set((await this.prisma.vehicle.findMany({ where: { fleet: { unitId: front.unitId } }, select: { id: true } })).map((v) => v.id)) : null;
    const shiftOf = new Map((dto.shifts ?? []).map((s) => [s.driverId, s]));
    // Últimos 14 dias antes do início: para a escala nova continuar a sequência de cada um.
    const window = Array.from({ length: 14 }, (_, k) => shiftDay(from, -14 + k));
    const position = new Map<string, number>();
    let filled = 0;
    let removed = 0;
    const done: string[] = [];
    const blocked: { id: string; name: string; issues: Issue[] }[] = [];
    for (const p of people) {
      const scale = p.workScale && CYCLES[p.workScale] ? p.workScale : fallback;
      const preferred = position.get(scale) ?? 0;
      position.set(scale, preferred + 1);
      const current = await this.scheduleOf(p.id, shiftDay(from, -14), lastDay);
      const history = new Set(window.filter((d) => current.has(d)));
      const index = continuingIndex(scale, spread, window, history, preferred);
      // Posto: o do último dia na escala antes do início (turno, veículo, frente, destino).
      const last = await this.prisma.assignment.findFirst({
        where: { driverId: p.id, day: { lt: dayDate(from) } },
        orderBy: { day: 'desc' },
        select: { shiftStart: true, shiftEnd: true, vehicleId: true, workFrontId: true, destinationName: true },
      });
      const own = shiftOf.get(p.id);
      const days0 = mine.get(p.id) ?? new Map();
      const pattern = range.filter((d) => isAutoWorkDay(d, scale, index, spread));
      const target = (dto.replace ? pattern : pattern.filter((d) => !days0.has(d))).filter((d) => !marked.has(`${p.id}|${d}`));
      const drop = dto.replace ? range.filter((d) => days0.has(d) && !pattern.includes(d)) : [];
      const shiftFor = (d: string) => ({
        start: own?.start ?? days0.get(d)?.shiftStart ?? last?.shiftStart ?? dto.shiftStart ?? '07:00',
        end: own?.end ?? days0.get(d)?.shiftEnd ?? last?.shiftEnd ?? dto.shiftEnd ?? '16:00',
      });
      // Nada a mudar: o mês já está no padrão.
      const unchanged = (d: string) => {
        const was = days0.get(d);
        const h = shiftFor(d);
        return !!was && was.shiftStart === h.start && was.shiftEnd === h.end && (!front || was.workFrontId === front.id);
      };
      const write = target.filter((d) => !unchanged(d));
      if (!write.length && !drop.length) continue;
      const changes = new Map<string, ScheduleDay | null>([...write.map((d) => [d, { day: d, ...shiftFor(d) }] as const), ...drop.map((d) => [d, null] as const)]);
      const { errors } = newIssues(current, changes);
      if (errors.length && !dto.acceptRisk) {
        blocked.push({ id: p.id, name: p.name, issues: errors });
        continue;
      }
      const risk = errors.length ? { riskAcceptedBy: actor, riskAcceptedAt: new Date(), riskNote: note } : {};
      const data = write.map((d) => {
        const was = days0.get(d);
        if (was?.vehicleId) refs.release(d, was.vehicleId);
        const wanted = was?.vehicleId ?? last?.vehicleId ?? null;
        // Frente escolhida vale para todos; o veículo só fica se for do mesmo contrato da frente.
        const vehicleId = frontVehicles && wanted && !frontVehicles.has(wanted) ? null : wanted;
        const frontId = front ? front.id : was?.workFrontId ?? last?.workFrontId ?? null;
        const destination = was ? was.destinationName : !front || last?.workFrontId === front.id ? last?.destinationName ?? null : null;
        return { tenantId, driverId: p.id, day: dayDate(d), shiftStart: shiftFor(d).start, shiftEnd: shiftFor(d).end, ...refs.take(d, vehicleId, frontId), destinationName: destination, updatedByName: actor, ...risk };
      });
      const rewrite = [...drop, ...write.filter((d) => days0.has(d))];
      await this.prisma.$transaction([
        this.prisma.assignment.deleteMany({ where: { driverId: p.id, day: { in: rewrite.map(dayDate) } } }),
        this.prisma.assignment.createMany({ data, skipDuplicates: true }),
      ]);
      filled += write.length;
      removed += drop.length;
      done.push(p.name);
    }
    return { month: dto.month, drivers: done.length, days: filled, removed, blocked, rules: rulesFor(blocked.flatMap((b) => b.issues)) };
  }

  /**
   * Quem trabalha na frente: colaboradores com dia na escala dela nos 60 dias antes do mês ou no próprio mês
   * (a escala automática marca estes ao escolher a frente).
   */
  async frontMembers(workFrontId: string, month: string) {
    const days = monthDays(month);
    const from = dayDate(shiftDay(days[0], -60));
    const rows = await this.prisma.assignment.findMany({
      where: { workFrontId, day: { gte: from, lte: dayDate(days[days.length - 1]) }, driver: { isActive: true } },
      distinct: ['driverId'],
      select: { driverId: true },
    });
    return { driverIds: rows.map((r) => r.driverId) };
  }

  /** Escala de trabalho de um ou mais colaboradores (5X2, 12X36...); vazio volta para "reconhecida pelo mês". */
  async setScale(dto: WorkScaleDto) {
    const scale = dto.scale ? dto.scale.toUpperCase() : null;
    if (scale && !scaleOf(scale)) throw new BadRequestException('Escala desconhecida. Escolha uma da lista.');
    const ids = [...new Set(dto.driverIds)];
    const found = await this.prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true } });
    if (found.length !== ids.length) throw new NotFoundException('Colaborador não encontrado.');
    await this.prisma.employee.updateMany({ where: { id: { in: found.map((e) => e.id) } }, data: { workScale: scale } });
    return { updated: found.length, scale };
  }

  /**
   * Muda a frente de trabalho dos colaboradores nos dias de escala do mês (a partir de `from`, se vier). Onde o veículo
   * do dia é de outro contrato, ele sai da escala daquele dia (a frente nova manda); os horários não mudam.
   */
  async setFront(dto: WorkFrontMonthDto, userId: string) {
    const days = monthDays(dto.month);
    const from = dto.from && dto.from > days[0] ? dto.from : days[0];
    const last = days[days.length - 1];
    if (from > last) throw new BadRequestException('O dia de início precisa estar no mês.');
    const front = await this.prisma.workFront.findFirst({ where: { id: dto.workFrontId, isActive: true }, select: { id: true, name: true, unitId: true } });
    if (!front) throw new NotFoundException('Frente de trabalho não encontrada.');
    const ids = [...new Set(dto.driverIds)];
    const found = await this.prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true } });
    if (found.length !== ids.length) throw new NotFoundException('Colaborador não encontrado.');
    const where = { driverId: { in: dto.driverIds }, day: { gte: dayDate(from), lte: dayDate(last) } };
    const actor = await this.actorName(userId);
    const [moved, updated] = await this.prisma.$transaction([
      this.prisma.assignment.updateMany({ where: { ...where, vehicle: { fleet: { unitId: { not: front.unitId } } } }, data: { vehicleId: null } }),
      this.prisma.assignment.updateMany({ where, data: { workFrontId: front.id, updatedByName: actor } }),
    ]);
    return { front: front.name, days: updated.count, vehiclesCleared: moved.count };
  }

  /** Dias de escala dos colaboradores no mês, a partir de [from] (ou do dia 1). */
  private monthRange(month: string, from?: string) {
    const days = monthDays(month);
    const start = from && from > days[0] ? from : days[0];
    const last = days[days.length - 1];
    if (start > last) throw new BadRequestException('O dia de início precisa estar no mês.');
    return { start, last };
  }

  /**
   * Troca o veículo (frota/placa) dos colaboradores nos dias de escala do mês. Recusa se o veículo já está com outro
   * motorista no mesmo horário em algum desses dias. Frente de outro contrato sai dos dias alterados.
   */
  async setVehicle(dto: VehicleMonthDto, userId: string) {
    const { start, last } = this.monthRange(dto.month, dto.from);
    const ids = [...new Set(dto.driverIds)];
    const where = { driverId: { in: ids }, day: { gte: dayDate(start), lte: dayDate(last) } };
    const actor = await this.actorName(userId);
    if (!dto.vehicleId) {
      const r = await this.prisma.assignment.updateMany({ where, data: { vehicleId: null, updatedByName: actor } });
      return { vehicle: null, days: r.count, frontsCleared: 0 };
    }
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id: dto.vehicleId, isActive: true }, select: { id: true, plate: true, fleet: { select: { unitId: true } } } });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
    const [mine, others] = await Promise.all([
      this.prisma.assignment.findMany({ where, select: { day: true, shiftStart: true, shiftEnd: true } }),
      this.prisma.assignment.findMany({
        where: { vehicleId: vehicle.id, driverId: { notIn: ids }, day: { gte: dayDate(start), lte: dayDate(last) } },
        select: { day: true, shiftStart: true, shiftEnd: true, driver: { select: { name: true } } },
      }),
    ]);
    const clashes = others.filter((o) => mine.some((m) => m.day.getTime() === o.day.getTime() && shiftsOverlap({ start: m.shiftStart, end: m.shiftEnd }, { start: o.shiftStart, end: o.shiftEnd })));
    if (clashes.length) {
      const list = clashes.slice(0, 5).map((c) => `${c.day.toISOString().slice(8, 10)}/${c.day.toISOString().slice(5, 7)} com ${c.driver.name}`);
      throw new ConflictException(`O ${vehicle.plate} já está com outro motorista no mesmo horário: ${list.join('; ')}${clashes.length > 5 ? ` e mais ${clashes.length - 5}` : ''}.`);
    }
    const [fronts, updated] = await this.prisma.$transaction([
      this.prisma.assignment.updateMany({ where: { ...where, workFront: { unitId: { not: vehicle.fleet.unitId } } }, data: { workFrontId: null } }),
      this.prisma.assignment.updateMany({ where, data: { vehicleId: vehicle.id, updatedByName: actor } }),
    ]);
    return { vehicle: vehicle.plate, days: updated.count, frontsCleared: fronts.count };
  }

  /**
   * Troca o turno (horário) dos colaboradores nos dias de escala do mês. Confere a lei de cada um: fora da lei só com
   * o risco assumido e justificativa (409 LEGAL_RISK, como nos outros lugares da escala).
   */
  async setShift(dto: ShiftMonthDto, userId: string) {
    const { start, last } = this.monthRange(dto.month, dto.from);
    const ids = [...new Set(dto.driverIds)];
    const rows = await this.prisma.assignment.findMany({
      where: { driverId: { in: ids }, day: { gte: dayDate(start), lte: dayDate(last) } },
      select: { driverId: true, day: true, driver: { select: { name: true } } },
    });
    const byDriver = new Map<string, { name: string; days: string[] }>();
    for (const r of rows) {
      const d = byDriver.get(r.driverId) ?? { name: r.driver.name, days: [] };
      d.days.push(r.day.toISOString().slice(0, 10));
      byDriver.set(r.driverId, d);
    }
    const errors: Issue[] = [];
    const alerts: Issue[] = [];
    for (const [driverId, d] of byDriver) {
      const found = newIssues(
        await this.scheduleOf(driverId, shiftDay(monthDays(dto.month)[0], -7), last),
        new Map(d.days.map((day) => [day, { day, start: dto.start, end: dto.end }])),
      );
      errors.push(...found.errors.map((i) => ({ ...i, message: `${d.name} — ${i.message}` })));
      alerts.push(...found.alerts.map((i) => ({ ...i, message: `${d.name} — ${i.message}` })));
    }
    const note = clean(dto.riskNote, 500);
    if (errors.length && !dto.acceptRisk) {
      throw new ConflictException({ statusCode: 409, code: 'LEGAL_RISK', message: 'O turno novo deixa a escala fora da lei. Revise ou, se for mesmo necessário, assuma o risco com uma justificativa.', issues: [...errors, ...alerts], rules: rulesFor([...errors, ...alerts]) });
    }
    if (errors.length && (!note || note.length < 10)) throw new BadRequestException('Para gravar fora da lei, escreva a justificativa (pelo menos 10 letras).');
    const actor = await this.actorName(userId);
    const risk = errors.length ? { riskAcceptedBy: actor, riskAcceptedAt: new Date(), riskNote: note } : {};
    const r = await this.prisma.assignment.updateMany({
      where: { driverId: { in: ids }, day: { gte: dayDate(start), lte: dayDate(last) } },
      data: { shiftStart: dto.start, shiftEnd: dto.end, updatedByName: actor, ...risk },
    });
    return { days: r.count, warnings: alerts };
  }

  /** Legenda da escala da empresa: descrição das siglas fixas e dos turnos, e as siglas da empresa (com tipo e cor). */
  async legend() {
    return { items: await this.legendList() };
  }

  private async legendList(): Promise<LegendItem[]> {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: this.requireTenant() }, select: { scheduleLegend: true } });
    return legendItems(tenant?.scheduleLegend);
  }

  /**
   * Grava a legenda. Sigla da empresa ainda usada na escala (dias marcados ou dias de trabalho com ela) não pode
   * sair nem mudar de tipo: a API diz em quantos dias ela está.
   */
  async saveLegend(dto: LegendDto) {
    const norm = (v?: string | null) => (v ?? '').replace(/\s+/g, '').toUpperCase();
    const items = dto.items
      .map((i) => ({ code: norm(i.code), label: i.label.replace(/\s+/g, ' ').trim(), kind: i.kind ?? null, color: i.color ?? null, alias: norm(i.alias) || null, from: norm(i.from) || null }))
      .filter((i) => i.code && i.label);
    for (const i of items) {
      if (!/^[A-Z0-9]{1,8}$/.test(i.code)) throw new BadRequestException(`Sigla "${i.code}": use só letras e números, até 8.`);
      if (!isCustomCode(i.code) && !['F', 'T'].includes(i.code) && !isShiftCode(i.code)) throw new BadRequestException(`A sigla ${i.code} é reservada. Escolha outra.`);
      if (isCustomCode(i.code)) i.alias = null;
      else i.from = null;
      if (i.alias === i.code) i.alias = null;
      if (i.alias && !/^[A-Z0-9]{1,8}$/.test(i.alias)) throw new BadRequestException(`Sigla "${i.alias}": use só letras e números, até 8.`);
    }
    const dup = items.find((i, k) => items.findIndex((o) => o.code === i.code) !== k);
    if (dup) throw new BadRequestException(`A sigla ${dup.code} aparece duas vezes.`);
    // A sigla que aparece (a escolhida em F, T e turnos, ou a da empresa) não pode repetir: a grade ficaria ambígua.
    const shown = items.map((i) => i.alias ?? i.code);
    const twice = shown.find((c, k) => shown.indexOf(c) !== k);
    if (twice) throw new BadRequestException(`A sigla ${twice} aparece duas vezes na legenda. Escolha outra.`);
    const taken = items.find((i) => i.alias && (FIXED_CODES.includes(i.alias) || isShiftCode(i.alias)) && !items.some((o) => o.code === i.alias && o.alias));
    if (taken) throw new BadRequestException(`A sigla ${taken.alias} já é usada pela escala. Escolha outra para ${taken.code}.`);
    const before = new Map((await this.legendList()).filter((i) => i.kind).map((i) => [i.code, i]));
    // Sigla da empresa trocada (ex.: FE para FER): os dias com a antiga passam para a nova.
    const renames = items.filter((i) => isCustomCode(i.code) && i.from && i.from !== i.code && before.has(i.from) && !items.some((o) => o.code === i.from));
    const renamedTo = new Map(renames.map((i) => [i.from!, i.code]));
    const after = new Map(items.filter((i) => isCustomCode(i.code)).map((i) => [i.code, { ...i, kind: i.kind ?? 'AUSENCIA' }]));
    for (const r of renames) if (before.has(r.code)) throw new BadRequestException(`A sigla ${r.code} já existe. Escolha outra para ${r.from}.`);
    for (const [code, old] of before) {
      const next = after.get(renamedTo.get(code) ?? code);
      if (next && next.kind === old.kind) continue;
      const [marks, work] = await Promise.all([
        this.prisma.scheduleMark.count({ where: { code } }),
        this.prisma.assignment.count({ where: { code } }),
      ]);
      const used = marks + work;
      if (!used) continue;
      const where = `${used} ${used === 1 ? 'dia' : 'dias'} da escala`;
      throw new ConflictException(next
        ? `A sigla ${code} está em ${where}. Para mudar o tipo dela, tire-a desses dias antes (ou crie outra sigla).`
        : `A sigla ${code} está em ${where}. Tire-a desses dias antes de apagar da legenda.`);
    }
    const map = Object.fromEntries(items.map((i) => [
      i.code,
      isCustomCode(i.code) ? { label: i.label, kind: i.kind ?? 'AUSENCIA', color: i.color ?? 'cinza' } : i.alias ? { label: i.label, alias: i.alias } : i.label,
    ]));
    for (const r of renames) {
      await this.prisma.scheduleMark.updateMany({ where: { code: r.from! }, data: { code: r.code } });
      await this.prisma.assignment.updateMany({ where: { code: r.from! }, data: { code: r.code } });
    }
    await this.prisma.tenant.update({ where: { id: this.requireTenant() }, data: { scheduleLegend: map } });
    return { items: legendItems(map) };
  }

  /** Sigla de trabalho do dia (ex.: TR): precisa estar na legenda como trabalho. Vazio: null (o dia fica T). */
  private async workCode(raw?: string | null): Promise<string | null> {
    const code = raw?.replace(/\s+/g, '').toUpperCase();
    if (!code) return null;
    const item = (await this.legendList()).find((i) => i.code === code);
    if (!item || item.kind !== 'TRABALHO') throw new BadRequestException(`A sigla ${code} não é uma sigla de trabalho da legenda. Cadastre-a em "Legenda e siglas".`);
    return code;
  }

  /** Recusa escalar trabalho em dia com ausência marcada (diz qual sigla e o que fazer). */
  private async refuseMarked(driverId: string, days: string[]) {
    const mark = await this.prisma.scheduleMark.findFirst({ where: { driverId, day: { in: days.map(dayDate) } }, orderBy: { day: 'asc' }, select: { day: true, code: true } });
    if (!mark) return;
    const label = (await this.legendList()).find((i) => i.code === mark.code)?.label;
    const day = mark.day.toISOString().slice(0, 10);
    throw new ConflictException(`Dia ${day.slice(8, 10)}/${day.slice(5, 7)} está marcado como ${mark.code}${label ? ` (${label})` : ''}. Tire a marca do dia para escalar trabalho.`);
  }

  /**
   * Marca uma ausência da legenda (férias, atestado...) num período do colaborador, ou tira as marcas (sem sigla).
   * Dias de trabalho no período só são trocados com [replaceWork]; sem ele, a API recusa e diz quantos são.
   */
  async mark(dto: ScheduleMarkDto, userId: string) {
    const tenantId = this.requireTenant();
    if (dto.to < dto.from) throw new BadRequestException('A data final é anterior à inicial.');
    const days = daysInRange(dto.from, dto.to, [0, 1, 2, 3, 4, 5, 6]);
    if (days.length > 186) throw new BadRequestException('Marque no máximo 186 dias de uma vez.');
    const driver = await this.prisma.employee.findFirst({ where: { id: dto.driverId }, select: { id: true, name: true } });
    if (!driver) throw new NotFoundException('Colaborador não encontrado.');
    const range = { driverId: driver.id, day: { gte: dayDate(dto.from), lte: dayDate(dto.to) } };
    const code = dto.code?.replace(/\s+/g, '').toUpperCase() || null;
    if (!code) {
      const { count } = await this.prisma.scheduleMark.deleteMany({ where: range });
      return { marked: 0, removedMarks: count, removedWork: 0 };
    }
    const item = (await this.legendList()).find((i) => i.code === code);
    if (!item || item.kind !== 'AUSENCIA') throw new BadRequestException(`A sigla ${code} não é uma ausência da legenda. Cadastre-a em "Legenda e siglas".`);
    const work = await this.prisma.assignment.count({ where: range });
    if (work && !dto.replaceWork) {
      throw new ConflictException({
        statusCode: 409,
        code: 'HAS_WORK',
        work,
        message: `${driver.name} tem ${work} ${work === 1 ? 'dia' : 'dias'} de trabalho no período. Ao marcar ${code} (${item.label}), ${work === 1 ? 'esse dia sai' : 'esses dias saem'} da escala.`,
      });
    }
    const actor = await this.actorName(userId);
    const notes = clean(dto.notes, 300);
    const [removedWork] = await this.prisma.$transaction([
      this.prisma.assignment.deleteMany({ where: range }),
      this.prisma.scheduleMark.deleteMany({ where: range }),
      this.prisma.scheduleMark.createMany({ data: days.map((day) => ({ tenantId, driverId: driver.id, day: dayDate(day), code, notes, updatedByName: actor })) }),
    ]);
    return { marked: days.length, removedMarks: 0, removedWork: removedWork.count };
  }

  /** Leis e observações da escala (tela e impressão). */
  rules() {
    return { rules: Object.entries(RULES).map(([code, rule]) => ({ code, ...rule })), notes: PRINT_NOTES };
  }

  /** Escala de hoje (fuso da empresa) do colaborador ligado ao usuário, para o app. */
  async todayFor(userId: string, now = new Date()) {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    if (!account?.employeeId) return null;
    const day = localDay(now, dashboardTimeZone());
    const row = await this.prisma.assignment.findFirst({
      where: { day: dayDate(day), driverId: account.employeeId },
      include: { vehicle: { select: { id: true, plate: true, prefix: true, isActive: true } }, workFront: { select: { id: true, name: true, isActive: true } } },
    });
    if (!row) return null;
    const vehicle = row.vehicle?.isActive ? row.vehicle : null;
    const front = row.workFront?.isActive ? row.workFront : null;
    return {
      day,
      vehicleId: vehicle?.id ?? null,
      vehicleLabel: vehicle ? vehicleLabel(vehicle) : null,
      workFrontId: front?.id ?? null,
      workFrontName: front?.name ?? null,
      destinationName: row.destinationName,
      notes: row.notes,
      shiftStart: row.shiftStart,
      shiftEnd: row.shiftEnd,
    };
  }

  /** Situação da escala do mês no app: função Escala ligada na empresa e se o mês já foi lançado. */
  async publication(month: string) {
    const tenantId = this.requireTenant();
    const [tenant, pub] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { scheduleEnabled: true } }),
      this.prisma.schedulePublication.findFirst({ where: { month }, select: { publishedAt: true, publishedByName: true } }),
    ]);
    return { month, enabled: tenant?.scheduleEnabled ?? true, published: !!pub, publishedAt: pub?.publishedAt ?? null, publishedByName: pub?.publishedByName ?? null };
  }

  /** Lança (ou tira) a escala do mês no app: só depois de lançada o colaborador vê turno e folga. */
  async setPublication(dto: SchedulePublicationDto, userId: string) {
    const tenantId = this.requireTenant();
    if (dto.published) {
      const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { scheduleEnabled: true } });
      if (!tenant?.scheduleEnabled) throw new BadRequestException('A função Escala está desligada nas configurações da empresa: ligue antes de lançar no app.');
      const actor = await this.actorName(userId);
      await this.prisma.schedulePublication.upsert({
        where: { tenantId_month: { tenantId, month: dto.month } },
        create: { tenantId, month: dto.month, publishedByName: actor },
        update: { publishedByName: actor, publishedAt: new Date() },
      });
    } else {
      await this.prisma.schedulePublication.deleteMany({ where: { month: dto.month } });
    }
    return this.publication(dto.month);
  }
}
