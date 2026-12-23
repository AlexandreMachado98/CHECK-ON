import { recordSubmissionIssue } from '../common/submission-issues';
import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { resolveReportRange } from '../dashboard/report-period';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';
import { PrismaService } from '../prisma/prisma.service';
import { ReportQueryDto } from '../dashboard/report-period';
import { MAX_LEG_KM, raiseMileageWhere } from '../common/mileage';
import { ManagerEditLegDto, RouteLegDto, RouteReportQueryDto } from './route.dto';
import { buildKmSummary, cleanPlace, kmDriven, legMaxKm, legProblem, localDay, mergeTrips as planTripMerge, routeLabel, type KmLeg } from './route-rules';

export interface RouteUser {
  id: string;
  tenantId: string;
  role: string;
}

export type SaveLegResult = { status: 'CREATED' | 'UPDATED' | 'DUPLICATE' | 'DELETED'; clientId: string; legId: string; kmDriven: number | null };
export type SyncLegResult =
  | SaveLegResult
  | { status: 'REJECTED'; clientId: string; message: string } // erro de dados: não adianta reenviar
  | { status: 'RETRY'; clientId: string; message: string }; // falha temporária: o app deve tentar de novo

/** Linhas do relatório de uma vez. Acima disso, o relatório avisa que foi cortado e pede um período menor. */
export const MAX_REPORT_ROWS = 5000;
const TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Janela do "meu dia": destinos iniciados nas últimas 36 h (turno da noite que vira o dia) e os em andamento. */
const MY_DAY_HOURS = 36;
/** Até quantas horas depois da saída o motorista ainda pode corrigir ou descartar o destino pelo app. Depois, só o gestor. */
export const DRIVER_EDIT_HOURS = 48;
/** Rota aberta há mais que isso (de outro dia) é "esquecida": precisa ser encerrada antes de abrir outra. Igual ao app. */
export const STALE_HOURS = 16;

@Injectable()
export class RouteService {
  private readonly logger = new Logger(RouteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  /**
   * Grava um trecho pelo clientId. Primeiro envio cria (trecho aberto ou já fechado); um segundo envio do
   * mesmo trecho aberto, agora com a chegada, fecha. Reenvio de trecho já gravado não muda nada (DUPLICATE).
   * O km do veículo sobe para o maior km informado, como na inspeção.
   */
  async save(dto: RouteLegDto, user: RouteUser): Promise<SaveLegResult> {
    if (dto.discarded) return this.discard(dto, user);
    const startedAt = new Date(dto.startedAt);
    const endedAt = dto.endedAt ? new Date(dto.endedAt) : null;
    const input = { kind: dto.kind, originName: dto.originName, destinationName: dto.destinationName, startKm: dto.startKm, endKm: dto.endKm ?? null, startedAt, endedAt };
    const problem = legProblem(input, new Date());
    if (problem) throw new BadRequestException(problem);

    const tenantId = this.requireTenant();
    const driverId = await this.ownDriverId(user);

    const existing = await this.prisma.routeLeg.findFirst({ where: { tenantId, clientId: dto.clientId } });
    if (existing && dto.edited) return this.editExisting(existing, dto, driverId, endedAt, user.id);
    if (existing) return this.closeExisting(existing, dto, driverId, endedAt);

    if (input.endKm == null) await this.checkForgottenRoute(driverId, dto.clientId, startedAt);
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id: dto.vehicleId, isActive: true }, select: { id: true, fleet: { select: { unitId: true } } } });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
    const workFrontId = await this.checkWorkFront(dto.workFrontId, vehicle.fleet.unitId);

    try {
      const leg = await this.prisma.$transaction(async (tx) => {
        const created = await tx.routeLeg.create({
          data: {
            tenantId,
            vehicleId: vehicle.id,
            driverId,
            workFrontId,
            clientId: dto.clientId,
            tripId: dto.tripId,
            kind: dto.kind,
            originName: cleanPlace(dto.originName),
            destinationName: cleanPlace(dto.destinationName),
            startKm: dto.startKm,
            endKm: input.endKm,
            startedAt,
            endedAt,
          },
        });
        await this.raiseMileage(tx, vehicle.id, legMaxKm(input));
        return created;
      }, TRANSACTION);
      return { status: 'CREATED', clientId: dto.clientId, legId: leg.id, kmDriven: kmDriven(leg) };
    } catch (error) {
      // Dois envios simultâneos do mesmo clientId: o segundo esbarra no índice único.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const duplicate = await this.prisma.routeLeg.findFirst({ where: { tenantId, clientId: dto.clientId } });
        if (duplicate) return { status: 'DUPLICATE', clientId: dto.clientId, legId: duplicate.id, kmDriven: kmDriven(duplicate) };
      }
      throw error;
    }
  }

  /**
   * A frente escolhida precisa ser do contrato do veículo. Frente desativada depois da escolha ainda vale
   * (a rota foi feita antes, talvez sem internet). Sem frente: segue (app antigo ou contrato sem frentes).
   */
  private async checkWorkFront(id: string | undefined, unitId: string): Promise<string | null> {
    if (!id) return null;
    const front = await this.prisma.workFront.findFirst({ where: { id, unitId }, select: { id: true } });
    if (!front) throw new BadRequestException('Frente de trabalho inválida para este veículo. Atualize os dados do aplicativo e escolha de novo.');
    return front.id;
  }

  /** Trecho que já existe: fecha se estava aberto e agora chegou a chegada; senão, é reenvio. */
  private async closeExisting(
    existing: { id: string; driverId: string; vehicleId: string; startKm: number; endKm: number | null; destinationName: string | null },
    dto: RouteLegDto,
    driverId: string,
    endedAt: Date | null,
  ): Promise<SaveLegResult> {
    if (existing.driverId !== driverId) throw new ForbiddenException('Este destino pertence a outro motorista.');
    const duplicate: SaveLegResult = { status: 'DUPLICATE', clientId: dto.clientId, legId: existing.id, kmDriven: kmDriven(existing) };
    if (existing.endKm != null || dto.endKm == null || !endedAt) return duplicate;
    if (dto.endKm < existing.startKm) throw new BadRequestException('O km de chegada não pode ser menor que o km inicial.');
    if (dto.endKm - existing.startKm > MAX_LEG_KM) throw new BadRequestException(`Mais de ${MAX_LEG_KM.toLocaleString('pt-BR')} km num trecho: confira o km de chegada (parece um número a mais).`);

    const endKm = dto.endKm;
    await this.prisma.$transaction(async (tx) => {
      // O local de chegada (ex.: garagem, no fim da volta) vem junto com a chegada.
      const arrival = existing.destinationName ? undefined : cleanPlace(dto.destinationName);
      await tx.routeLeg.update({ where: { id: existing.id }, data: { endKm, endedAt, ...(arrival ? { destinationName: arrival } : {}) } });
      await this.raiseMileage(tx, existing.vehicleId, endKm);
    }, TRANSACTION);
    return { status: 'UPDATED', clientId: dto.clientId, legId: existing.id, kmDriven: endKm - existing.startKm };
  }

  /**
   * Rota esquecida: o motorista não abre uma rota nova enquanto tem outra aberta desde mais de [STALE_HOURS] horas
   * antes (de outro dia). Ele encerra (km de chegada) ou descarta a antiga primeiro, no app.
   */
  private async checkForgottenRoute(driverId: string, clientId: string, startedAt: Date) {
    const [old] = await this.prisma.routeLeg.findMany({
      where: { driverId, endedAt: null, clientId: { not: clientId }, startedAt: { lt: new Date(startedAt.getTime() - STALE_HOURS * 60 * 60 * 1000) } },
      orderBy: { startedAt: 'desc' },
      take: 1,
      select: { startedAt: true, kind: true, destinationName: true, originName: true },
    });
    if (!old) return;
    const when = old.startedAt.toLocaleString('pt-BR', { timeZone: dashboardTimeZone(), day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const where = old.kind === 'IDA' ? `para ${old.destinationName ?? 'o destino'}` : `de ${old.originName ?? 'o ponto de partida'}`;
    throw new BadRequestException(`Você tem uma rota aberta desde ${when} (${where}). Encerre ou descarte essa rota no app antes de começar outra.`);
  }

  /** O destino é do motorista e ainda está no prazo para ele mesmo corrigir ou descartar. */
  private checkDriverCanChange(existing: { driverId: string; startedAt: Date }, driverId: string, now = new Date()) {
    if (existing.driverId !== driverId) throw new ForbiddenException('Este destino pertence a outro motorista.');
    if (now.getTime() - existing.startedAt.getTime() > DRIVER_EDIT_HOURS * 60 * 60 * 1000) {
      throw new BadRequestException(`Destinos com mais de ${DRIVER_EDIT_HOURS} horas só podem ser alterados pelo gestor, no portal.`);
    }
  }

  /**
   * Correção feita pelo motorista no app: regrava o lugar, a frente e os km do destino (o veículo, o sentido e a
   * saída não mudam). Fecha o destino se a chegada veio junto. O km do veículo só sobe, como nos outros registros.
   */
  private async editExisting(
    existing: { id: string; clientId: string; kind: string; driverId: string; vehicleId: string; startedAt: Date; startKm: number; endKm: number | null; endedAt: Date | null; originName: string | null; destinationName: string | null },
    dto: RouteLegDto,
    driverId: string,
    endedAt: Date | null,
    userId: string,
  ): Promise<SaveLegResult> {
    this.checkDriverCanChange(existing, driverId);
    // Placa errada: o motorista pode trocar o veículo do destino (o novo precisa estar ativo).
    const changing = !!dto.vehicleId && dto.vehicleId !== existing.vehicleId;
    const vehicle = await this.prisma.vehicle.findFirst({
      where: changing ? { id: dto.vehicleId, isActive: true } : { id: existing.vehicleId },
      select: { id: true, fleet: { select: { unitId: true } } },
    });
    if (!vehicle) throw new NotFoundException(changing ? 'Veículo não encontrado ou inativo.' : 'Veículo não encontrado.');
    const workFrontId = await this.checkWorkFront(dto.workFrontId, vehicle.fleet.unitId);
    const endKm = dto.endKm ?? existing.endKm;
    if (endKm != null && endKm < dto.startKm) throw new BadRequestException('O km de chegada não pode ser menor que o km inicial.');
    const finishedAt = endKm == null ? null : (existing.endedAt ?? endedAt ?? new Date());

    const leg = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.routeLeg.update({
        where: { id: existing.id },
        data: {
          vehicleId: vehicle.id,
          workFrontId,
          originName: cleanPlace(dto.originName),
          destinationName: cleanPlace(dto.destinationName),
          startKm: dto.startKm,
          endKm,
          endedAt: finishedAt,
        },
      });
      await this.raiseMileage(tx, vehicle.id, Math.max(dto.startKm, endKm ?? 0));
      return updated;
    }, TRANSACTION);
    // O gestor fica sabendo de toda correção do motorista (Painel do dia), com o que mudou.
    const changes = [
      vehicle.id !== existing.vehicleId ? 'veículo trocado' : null,
      leg.startKm !== existing.startKm ? `km de saída ${existing.startKm.toLocaleString('pt-BR')} → ${leg.startKm.toLocaleString('pt-BR')}` : null,
      leg.endKm !== existing.endKm ? `km de chegada ${existing.endKm == null ? 'vazio' : existing.endKm.toLocaleString('pt-BR')} → ${leg.endKm == null ? 'vazio' : leg.endKm.toLocaleString('pt-BR')}` : null,
      (existing.kind === 'IDA' ? leg.destinationName !== existing.destinationName : leg.originName !== existing.originName) ? 'lugar' : null,
    ].filter(Boolean);
    const tenantId = this.cls.get<string>('tenantId');
    if (changes.length && tenantId) {
      await recordSubmissionIssue(this.prisma, tenantId, { kind: 'ROTA_EDITADA', clientId: existing.clientId, userId, vehicleId: vehicle.id, reason: `${routeLabel(leg)}: ${changes.join('; ')}`, accepted: true });
    }
    return { status: 'UPDATED', clientId: dto.clientId, legId: leg.id, kmDriven: kmDriven(leg) };
  }

  /** Viagem descartada pelo motorista no app: apaga este destino. Reenvio (ou destino que nunca chegou) não dá erro. */
  private async discard(dto: RouteLegDto, user: RouteUser): Promise<SaveLegResult> {
    const tenantId = this.requireTenant();
    const driverId = await this.ownDriverId(user);
    const existing = await this.prisma.routeLeg.findFirst({ where: { tenantId, clientId: dto.clientId } });
    if (!existing) return { status: 'DELETED', clientId: dto.clientId, legId: '', kmDriven: null };
    // Rota ainda aberta (esquecida) sai a qualquer momento: senão o motorista fica travado, sem poder abrir outra
    // nem lembrar o km de chegada. Destino já concluído segue o prazo de 48 h. O gestor vê o descarte no Painel do dia.
    if (existing.endKm == null) {
      if (existing.driverId !== driverId) throw new ForbiddenException('Este destino pertence a outro motorista.');
    } else this.checkDriverCanChange(existing, driverId);
    await this.prisma.routeLeg.delete({ where: { id: existing.id } });
    const km = existing.endKm != null ? `, ${existing.startKm.toLocaleString('pt-BR')} → ${existing.endKm.toLocaleString('pt-BR')} km` : `, saída ${existing.startKm.toLocaleString('pt-BR')} km`;
    await recordSubmissionIssue(this.prisma, this.requireTenant(), { kind: 'ROTA_DESCARTADA', clientId: existing.clientId, userId: user.id, vehicleId: existing.vehicleId, reason: `${routeLabel(existing)} descartado pelo motorista${km}`, accepted: true });
    return { status: 'DELETED', clientId: dto.clientId, legId: existing.id, kmDriven: null };
  }

  /** Processa um lote vindo do app, na ordem. Cada item é independente: um erro não derruba os demais. */
  async sync(legs: RouteLegDto[], user: RouteUser): Promise<SyncLegResult[]> {
    const results: SyncLegResult[] = [];
    for (const leg of legs) {
      try {
        results.push(await this.save(leg, user));
      } catch (error) {
        if (error instanceof HttpException && error.getStatus() < 500) {
          results.push({ status: 'REJECTED', clientId: leg.clientId, message: messageOf(error) });
          // O gestor vê no Painel do dia (antes, a recusa só aparecia no celular do motorista).
          const tenantId = this.cls.get<string>('tenantId');
          if (tenantId) await recordSubmissionIssue(this.prisma, tenantId, { kind: 'ROTA', clientId: leg.clientId, userId: user.id, vehicleId: leg.vehicleId, reason: messageOf(error), accepted: false });
        } else {
          this.logger.error(`Falha ao sincronizar o destino ${leg.clientId}`, error as Error);
          results.push({ status: 'RETRY', clientId: leg.clientId, message: 'Erro temporário no servidor.' });
        }
      }
    }
    return results;
  }

  /** Trechos em andamento do próprio motorista, do mais recente ao mais antigo. */
  /**
   * "Meu dia" para o app: os destinos recentes do motorista (com as viagens completas, inclusive a ida encerrada
   * esperando a volta) e as inspeções que ele concluiu hoje. Assim, ao trocar de celular, a rota e o
   * histórico continuam (o que só existe no celular antigo e não foi enviado não tem como vir).
   */
  async myDay(user: RouteUser, now = new Date()) {
    const driverId = await this.ownDriverId(user);
    const since = new Date(now.getTime() - MY_DAY_HOURS * 60 * 60 * 1000);
    const recent = await this.prisma.routeLeg.findMany({
      where: { driverId, OR: [{ startedAt: { gte: since } }, { endedAt: null }] },
      select: { tripId: true },
      orderBy: { startedAt: 'desc' },
      take: 60,
    });
    const tripIds = [...new Set(recent.map((leg) => leg.tripId))];
    const legs = tripIds.length
      ? await this.prisma.routeLeg.findMany({
          where: { driverId, tripId: { in: tripIds } },
          orderBy: { startedAt: 'asc' },
          include: { vehicle: { select: { plate: true, prefix: true } }, workFront: { select: { id: true, name: true } } },
        })
      : [];
    const today = startOfDayInTimeZone(now, dashboardTimeZone());
    const inspections = await this.prisma.checklist.findMany({
      where: { driverId, completedAt: { gte: today } },
      orderBy: { completedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        clientId: true,
        completedAt: true,
        vehicle: { select: { plate: true, prefix: true, status: true } },
        template: { select: { name: true } },
        _count: { select: { answers: { where: { nonConformity: { isNot: null } } } } },
      },
    });
    const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);
    return {
      legs: legs.map((leg) => ({
        clientId: leg.clientId,
        tripId: leg.tripId,
        vehicleId: leg.vehicleId,
        vehicleLabel: label(leg.vehicle),
        workFrontId: leg.workFront?.id ?? null,
        workFrontName: leg.workFront?.name ?? null,
        kind: leg.kind,
        originName: leg.originName,
        destinationName: leg.destinationName,
        startKm: leg.startKm,
        startedAt: leg.startedAt.toISOString(),
        endKm: leg.endKm,
        endedAt: leg.endedAt?.toISOString() ?? null,
      })),
      inspections: inspections.map((item) => ({
        clientId: item.clientId ?? item.id,
        vehicleLabel: label(item.vehicle),
        templateName: item.template.name,
        completedAt: item.completedAt!.toISOString(),
        vehicleStatus: item.vehicle.status,
        ncsOpened: item._count.answers,
      })),
    };
  }

  async open(user: RouteUser) {
    const driverId = await this.ownDriverId(user);
    const legs = await this.prisma.routeLeg.findMany({
      where: { driverId, endedAt: null },
      orderBy: { startedAt: 'desc' },
      take: 5,
      include: { vehicle: { select: { id: true, plate: true, prefix: true } }, workFront: { select: { id: true, name: true } } },
    });
    return legs.map((leg) => ({ ...leg, routeLabel: routeLabel(leg) }));
  }

  /**
   * Relatório de km rodados: um trecho por linha, com o motorista completo e se ele fez o checklist daquele
   * veículo no dia (no fuso da empresa), mais o total da viagem, o resumo e o total por motorista.
   */
  /**
   * Correção do gestor no portal (sem o prazo de 48 h do motorista): veículo, frente, lugares, km e horários. Com a
   * chegada, encerra uma rota esquecida. Registra quem corrigiu, quando e por quê. O km do veículo só sobe (para
   * baixar um km digitado errado, há a correção do km do veículo).
   */
  async managerEdit(id: string, dto: ManagerEditLegDto, userId: string) {
    const note = dto.note?.replace(/\s+/g, ' ').trim() ?? '';
    if (note.length < 5) throw new BadRequestException('Escreva o motivo da correção (pelo menos 5 letras).');
    const leg = await this.prisma.routeLeg.findFirst({ where: { id } });
    if (!leg) throw new NotFoundException('Trecho não encontrado.');
    const startedAt = new Date(dto.startedAt);
    const endKm = dto.endKm ?? null;
    const endedAt = dto.endedAt ? new Date(dto.endedAt) : null;
    if ((endKm == null) !== (endedAt == null)) throw new BadRequestException('Para encerrar o trecho, informe o km e a hora de chegada (ou deixe os dois vazios).');
    if (endKm != null && endKm < dto.startKm) throw new BadRequestException('O km de chegada não pode ser menor que o km de saída.');
    if (endedAt && endedAt < startedAt) throw new BadRequestException('A chegada não pode ser antes da saída.');
    if (startedAt.getTime() > Date.now() + 5 * 60_000 || (endedAt && endedAt.getTime() > Date.now() + 5 * 60_000)) throw new BadRequestException('A hora não pode ser no futuro.');
    const vehicleId = dto.vehicleId ?? leg.vehicleId;
    const vehicle = await this.prisma.vehicle.findFirst({
      where: vehicleId === leg.vehicleId ? { id: vehicleId } : { id: vehicleId, isActive: true },
      select: { id: true, fleet: { select: { unitId: true } } },
    });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
    const workFrontId = dto.workFrontId === undefined ? leg.workFrontId : dto.workFrontId ? await this.checkWorkFront(dto.workFrontId, vehicle.fleet.unitId) : null;
    if (workFrontId && dto.workFrontId === undefined && vehicle.id !== leg.vehicleId) {
      // Trocou o veículo e manteve a frente: ela precisa ser do contrato do veículo novo.
      await this.checkWorkFront(workFrontId, vehicle.fleet.unitId);
    }
    const actor = (await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } }))?.name ?? null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.routeLeg.update({
        where: { id: leg.id },
        data: {
          vehicleId: vehicle.id,
          workFrontId,
          originName: dto.originName === undefined ? leg.originName : cleanPlace(dto.originName),
          destinationName: dto.destinationName === undefined ? leg.destinationName : cleanPlace(dto.destinationName),
          startKm: dto.startKm,
          endKm,
          startedAt,
          endedAt,
          editedByName: actor,
          editedAt: new Date(),
          editNote: note.slice(0, 300),
        },
      });
      await this.raiseMileage(tx, vehicle.id, Math.max(dto.startKm, endKm ?? 0));
      return saved;
    }, TRANSACTION);
    return { id: updated.id, kmDriven: kmDriven(updated), editedByName: actor };
  }

  /**
   * Unifica viagens abertas por engano em duplicidade (o gestor escolhe quais). Com [dryRun], só mostra como fica.
   * Fica a viagem que começou primeiro, um trecho por sentido com os dados juntados; os duplicados saem.
   */
  async mergeTrips(tripIds: string[], dryRun: boolean, userId: string) {
    const legs = await this.prisma.routeLeg.findMany({
      where: { tripId: { in: [...new Set(tripIds)] } },
      select: { id: true, tripId: true, kind: true, driverId: true, vehicleId: true, workFrontId: true, originName: true, destinationName: true, startKm: true, endKm: true, startedAt: true, endedAt: true },
    });
    if (new Set(legs.map((l) => l.tripId)).size !== new Set(tripIds).size) throw new NotFoundException('Alguma viagem não foi encontrada (pode já ter sido excluída).');
    const plan = planTripMerge(legs);
    if (typeof plan === 'string') throw new BadRequestException(plan);
    const preview = {
      tripId: plan.tripId,
      removed: plan.remove.length,
      legs: plan.keep.map((l) => ({ kind: l.kind, label: routeLabel(l), startKm: l.startKm, endKm: l.endKm, startedAt: l.startedAt, endedAt: l.endedAt, kmDriven: kmDriven(l) })),
    };
    if (dryRun) return preview;
    const actor = (await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } }))?.name ?? null;
    await this.prisma.$transaction(async (tx) => {
      await tx.routeLeg.deleteMany({ where: { id: { in: plan.remove } } });
      for (const l of plan.keep) {
        await tx.routeLeg.update({
          where: { id: l.id },
          data: {
            tripId: l.tripId,
            workFrontId: l.workFrontId,
            originName: l.originName,
            destinationName: l.destinationName,
            startKm: l.startKm,
            endKm: l.endKm,
            startedAt: l.startedAt,
            endedAt: l.endedAt,
            editedByName: actor,
            editedAt: new Date(),
            editNote: `Viagens unificadas (${plan.remove.length} ${plan.remove.length === 1 ? 'trecho duplicado removido' : 'trechos duplicados removidos'}).`,
          },
        });
        await this.raiseMileage(tx, l.vehicleId, Math.max(l.startKm, l.endKm ?? 0));
      }
    }, TRANSACTION);
    return preview;
  }

  /** Exclui todos os trechos da viagem (do contrato de quem pede). O km do veículo não volta atrás. */
  async removeTrip(tripId: string) {
    const legs = await this.prisma.routeLeg.findMany({ where: { tripId }, select: { id: true } });
    if (!legs.length) throw new NotFoundException('Viagem não encontrada.');
    await this.prisma.routeLeg.deleteMany({ where: { id: { in: legs.map((leg) => leg.id) } } });
    return { ok: true, removed: legs.length };
  }

  /**
   * Km rodados no período, já somados (para os gráficos do painel): por dia, por frente de trabalho (com as vans
   * usadas em cada uma) e por veículo. Leve: não traz os dados do motorista nem o checklist.
   */
  async summary(query: ReportQueryDto) {
    const timeZone = dashboardTimeZone();
    const now = new Date();
    const range = resolveReportRange(query, now, timeZone);
    const found = await this.prisma.routeLeg.findMany({
      where: {
        ...(range.from || range.to ? { startedAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {}),
        ...(query.unitId ? { vehicle: { fleet: { unitId: query.unitId } } } : {}),
      },
      orderBy: { startedAt: 'asc' },
      take: MAX_REPORT_ROWS * 4,
      select: {
        tripId: true,
        startedAt: true,
        startKm: true,
        endKm: true,
        vehicle: { select: { id: true, plate: true, prefix: true, fleet: { select: { unit: { select: { name: true } } } } } },
        workFront: { select: { id: true, name: true } },
      },
    });
    const legs: KmLeg[] = found.map((leg) => ({
      day: localDay(leg.startedAt, timeZone),
      tripId: leg.tripId,
      km: kmDriven(leg),
      open: leg.endKm == null,
      vehicle: { id: leg.vehicle.id, plate: leg.vehicle.plate, prefix: leg.vehicle.prefix },
      front: leg.workFront,
      contract: leg.vehicle.fleet?.unit?.name ?? null,
    }));

    // Todos os dias do período (o gráfico não pode ter buracos); sem limite inicial, começa no primeiro trecho.
    const first = range.from ?? found[0]?.startedAt ?? now;
    const last = range.to ? new Date(range.to.getTime() - 1) : now;
    const days: string[] = [];
    for (let at = first.getTime() + DAY_MS / 2; at <= last.getTime() + DAY_MS / 2 && days.length < 400; at += DAY_MS) {
      const day = localDay(new Date(at), timeZone);
      if (days[days.length - 1] !== day) days.push(day);
    }
    return { period: { from: range.from?.toISOString() ?? null, to: range.to?.toISOString() ?? null, timeZone }, ...buildKmSummary(legs, days) };
  }

  async report(query: RouteReportQueryDto) {
    const timeZone = dashboardTimeZone();
    const range = resolveReportRange(query, new Date(), timeZone);
    const place = cleanPlace(query.place);
    const where: Prisma.RouteLegWhereInput = {
      ...(range.from || range.to ? { startedAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {}),
      ...(query.driverId ? { driverId: query.driverId } : {}),
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.unitId ? { vehicle: { fleet: { unitId: query.unitId } } } : {}),
      ...(query.status === 'OPEN' ? { endedAt: null } : query.status === 'DONE' ? { endedAt: { not: null } } : {}),
      ...(place ? { OR: [{ originName: { contains: place, mode: 'insensitive' } }, { destinationName: { contains: place, mode: 'insensitive' } }] } : {}),
    };

    const found = await this.prisma.routeLeg.findMany({
      where,
      orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }],
      take: MAX_REPORT_ROWS + 1,
      include: {
        vehicle: { select: { id: true, plate: true, prefix: true, fleet: { select: { unit: { select: { name: true } } } } } },
        workFront: { select: { id: true, name: true } },
        driver: { select: { id: true, name: true, matricula: true, jobTitle: true, departmentName: true, admissionDate: true, supervisor: { select: { name: true } } } },
      },
    });
    const truncated = found.length > MAX_REPORT_ROWS;
    const legs = truncated ? found.slice(0, MAX_REPORT_ROWS) : found;

    const checklistAt = await this.checklistDays(legs, timeZone);

    // Total da viagem: soma dos trechos já encerrados com o mesmo tripId (dentro do que o relatório trouxe).
    const tripKm = new Map<string, number>();
    for (const leg of legs) {
      const km = kmDriven(leg);
      if (km != null) tripKm.set(leg.tripId, (tripKm.get(leg.tripId) ?? 0) + km);
    }

    const rows = legs.map((leg) => {
      const day = localDay(leg.startedAt, timeZone);
      const at = checklistAt.get(`${leg.driverId}|${leg.vehicleId}|${day}`) ?? null;
      return {
        id: leg.id,
        tripId: leg.tripId,
        kind: leg.kind,
        routeLabel: routeLabel(leg),
        originName: leg.originName,
        destinationName: leg.destinationName,
        day,
        startedAt: leg.startedAt,
        endedAt: leg.endedAt,
        startKm: leg.startKm,
        endKm: leg.endKm,
        editedByName: leg.editedByName,
        editedAt: leg.editedAt,
        editNote: leg.editNote,
        kmDriven: kmDriven(leg),
        tripKm: tripKm.get(leg.tripId) ?? null,
        status: leg.endedAt ? ('DONE' as const) : ('OPEN' as const),
        vehicle: { id: leg.vehicle.id, plate: leg.vehicle.plate, prefix: leg.vehicle.prefix },
        // Contrato do veículo e a frente de trabalho que o motorista escolheu ao iniciar a rota (vazia nas rotas antigas).
        contract: leg.vehicle.fleet?.unit?.name ?? null,
        workFront: leg.workFront ? { id: leg.workFront.id, name: leg.workFront.name } : null,
        driver: {
          id: leg.driver.id,
          name: leg.driver.name,
          matricula: leg.driver.matricula,
          jobTitle: leg.driver.jobTitle,
          departmentName: leg.driver.departmentName,
          supervisorName: leg.driver.supervisor?.name ?? null,
          admissionDate: leg.driver.admissionDate,
        },
        checklist: { done: at != null, at },
      };
    });

    return { period: { from: range.from, to: range.to, timeZone }, truncated, maxRows: MAX_REPORT_ROWS, summary: summarize(rows), byDriver: byDriver(rows), rows };
  }

  /** Quando cada motorista concluiu checklist de cada veículo em cada dia: chave "motorista|veículo|AAAA-MM-DD". */
  private async checklistDays(legs: { driverId: string; vehicleId: string; startedAt: Date }[], timeZone: string): Promise<Map<string, Date>> {
    const found = new Map<string, Date>();
    if (legs.length === 0) return found;
    const times = legs.map((leg) => leg.startedAt.getTime());
    const from = startOfDayInTimeZone(new Date(Math.min(...times)), timeZone);
    // Dia seguinte ao último trecho, com folga para o horário de verão.
    const to = new Date(startOfDayInTimeZone(new Date(Math.max(...times)), timeZone).getTime() + DAY_MS * 1.5);
    const checklists = await this.prisma.checklist.findMany({
      where: {
        driverId: { in: [...new Set(legs.map((leg) => leg.driverId))] },
        vehicleId: { in: [...new Set(legs.map((leg) => leg.vehicleId))] },
        completedAt: { gte: from, lt: to },
      },
      select: { driverId: true, vehicleId: true, completedAt: true },
      orderBy: { completedAt: 'asc' },
    });
    for (const checklist of checklists) {
      if (!checklist.completedAt) continue;
      const key = `${checklist.driverId}|${checklist.vehicleId}|${localDay(checklist.completedAt, timeZone)}`;
      if (!found.has(key)) found.set(key, checklist.completedAt); // o primeiro do dia
    }
    return found;
  }

  /** O km do veículo só sobe, e só com salto plausível (mesma regra da inspeção e do abastecimento). */
  private raiseMileage(tx: Pick<PrismaService, 'vehicle'>, vehicleId: string, km: number) {
    return tx.vehicle.updateMany({ where: raiseMileageWhere(vehicleId, km), data: { mileage: km } });
  }

  private async ownDriverId(user: RouteUser): Promise<string> {
    const account = await this.prisma.user.findFirst({ where: { id: user.id }, select: { employeeId: true } });
    if (!account?.employeeId) {
      throw new BadRequestException('Seu usuário não está vinculado a um funcionário. Peça ao gestor para fazer o vínculo.');
    }
    const employee = await this.prisma.employee.findFirst({ where: { id: account.employeeId, isActive: true }, select: { id: true } });
    if (!employee) throw new ForbiddenException('Seu cadastro de colaborador está inativo. Procure o gestor.');
    return employee.id;
  }

  private requireTenant(): string {
    const tenantId = this.cls.get('tenantId');
    if (!tenantId) throw new ForbiddenException('Contexto de empresa ausente.');
    return tenantId;
  }
}

type Row = {
  kmDriven: number | null;
  tripId: string;
  day: string;
  status: 'OPEN' | 'DONE';
  vehicle: { id: string };
  driver: { id: string; name: string; matricula: string | null; jobTitle: string | null; departmentName: string | null; supervisorName: string | null };
  checklist: { done: boolean };
};

/** Dias de rota sem checklist: um por motorista, veículo e dia (não por trecho). */
function missingChecklistDays(rows: Row[]): number {
  return new Set(rows.filter((row) => !row.checklist.done).map((row) => `${row.driver.id}|${row.vehicle.id}|${row.day}`)).size;
}

function summarize(rows: Row[]) {
  return {
    legs: rows.length,
    openLegs: rows.filter((row) => row.status === 'OPEN').length,
    kmDriven: rows.reduce((total, row) => total + (row.kmDriven ?? 0), 0),
    trips: new Set(rows.map((row) => row.tripId)).size,
    drivers: new Set(rows.map((row) => row.driver.id)).size,
    daysWithoutChecklist: missingChecklistDays(rows),
  };
}

/** Total por motorista, de quem rodou mais para quem rodou menos. */
function byDriver(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row.driver.id, [...(groups.get(row.driver.id) ?? []), row]);
  return [...groups.values()]
    .map((list) => ({
      driverId: list[0].driver.id,
      name: list[0].driver.name,
      matricula: list[0].driver.matricula,
      jobTitle: list[0].driver.jobTitle,
      departmentName: list[0].driver.departmentName,
      supervisorName: list[0].driver.supervisorName,
      legs: list.length,
      openLegs: list.filter((row) => row.status === 'OPEN').length,
      trips: new Set(list.map((row) => row.tripId)).size,
      kmDriven: list.reduce((total, row) => total + (row.kmDriven ?? 0), 0),
      daysWithRoute: new Set(list.map((row) => row.day)).size,
      daysWithoutChecklist: missingChecklistDays(list),
    }))
    .sort((a, b) => b.kmDriven - a.kmDriven || a.name.localeCompare(b.name));
}

function messageOf(error: HttpException): string {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: string | string[] }).message;
  return Array.isArray(message) ? message.join(' ') : message ?? error.message;
}
