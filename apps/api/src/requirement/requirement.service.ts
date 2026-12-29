import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { currentUnitIds } from '../common/unit-scope';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { CompleteActionDto, CreateCheckDto, CreateRequirementDto, SuggestRequirementsDto, UpdateRequirementDto } from './requirement.dto';
import {
  CheckResult,
  REQUIREMENT_WARN_DAYS,
  RequirementIndicator,
  SUGGESTED_REQUIREMENTS,
  actionOverdue,
  addDaysIso,
  isoDay,
  nextCheckAfter,
  scheduleStatus,
  todayIso,
  warnDaysFor,
} from './requirement-rules';

type Actor = { id: string };
type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
const asDate = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`);
const HOUR = 60 * 60 * 1000;
/** Próxima verificação remarcada: no máximo 3 anos à frente. */
const MAX_RESCHEDULE_DAYS = 3 * 366;

/** Leitura viva de um indicador do sistema: texto e se está tudo certo, com alerta ou com falha. */
export type IndicatorReading = { indicator: RequirementIndicator; level: 'OK' | 'ALERTA' | 'FALHA' | 'SEM_DADOS'; text: string };

const REQUIREMENT_INCLUDE = { unit: { select: { id: true, name: true, client: true } } } as const;

/**
 * Matriz de requisitos legais e contratuais (G01): cada requisito tem fonte, responsável e
 * periodicidade de verificação. Cada verificação registra o resultado com evidência; o que não
 * atende (ou atende em parte) abre uma ação corretiva com responsável e prazo.
 */
@Injectable()
export class RequirementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly maintenance: MaintenanceService,
  ) {}

  async uploadPhoto(file: { buffer: Buffer; mimetype: string }) {
    return { photoUrl: await this.storage.uploadChecklistPhoto(file.buffer, file.mimetype, this.tenantId()) };
  }

  // ── Matriz ────────────────────────────────────────────────────────────────

  /** Matriz completa (só os requisitos da empresa toda e das frentes de quem pede), com o resumo. */
  async list() {
    const today = todayIso();
    const [requirements, openActions] = await Promise.all([
      this.prisma.legalRequirement.findMany({
        where: { isActive: true },
        include: REQUIREMENT_INCLUDE,
        orderBy: [{ nextCheckAt: 'asc' }, { title: 'asc' }],
      }),
      this.prisma.requirementCheck.findMany({
        where: { actionPlan: { not: null }, actionDoneAt: null, requirement: { isActive: true } },
        orderBy: { actionDueAt: 'asc' },
        select: { id: true, requirementId: true, result: true, checkedAt: true, actionPlan: true, actionOwner: true, actionDueAt: true },
      }),
    ]);
    const lastChecks = await this.lastChecks(requirements.filter((r) => r.lastCheckAt).map((r) => r.id));
    const readings = await this.readIndicators(requirements);
    const sees = currentUnitIds() === null;

    const items = requirements.map((r) => {
      const actions = openActions
        .filter((a) => a.requirementId === r.id)
        .map((a) => ({ ...this.actionView(a, today) }));
      return {
        ...this.requirementView(r, today),
        indicatorReading: r.indicator ? readings.get(this.indicatorKey(r.indicator, r.unitId)) ?? null : null,
        lastCheck: lastChecks.get(r.id) ?? null,
        openActions: actions,
        // Requisito da empresa toda: quem vê só algumas frentes consulta e verifica, mas só o administrador altera.
        canEdit: sees || r.unitId !== null,
      };
    });

    return { warnDays: REQUIREMENT_WARN_DAYS, summary: this.summarize(items, openActions, today), items };
  }

  /** Contagens para o painel. */
  async summary() {
    const today = todayIso();
    const [requirements, openActions] = await Promise.all([
      this.prisma.legalRequirement.findMany({ where: { isActive: true }, select: { nextCheckAt: true, frequencyDays: true, lastResult: true } }),
      this.prisma.requirementCheck.findMany({
        where: { actionPlan: { not: null }, actionDoneAt: null, requirement: { isActive: true } },
        select: { actionDueAt: true },
      }),
    ]);
    const items = requirements.map((r) => ({ schedule: scheduleStatus(r.nextCheckAt, r.frequencyDays, today), lastResult: r.lastResult }));
    return this.summarize(items, openActions, today);
  }

  /** Ficha do requisito: dados, indicador e o histórico de verificações com as evidências. */
  async detail(id: string) {
    const today = todayIso();
    const r = await this.prisma.legalRequirement.findFirst({ where: { id }, include: REQUIREMENT_INCLUDE });
    if (!r) throw new NotFoundException('Requisito não encontrado.');
    const [checks, readings] = await Promise.all([
      this.prisma.requirementCheck.findMany({ where: { requirementId: id }, orderBy: [{ checkedAt: 'desc' }, { createdAt: 'desc' }] }),
      this.readIndicators([r]),
    ]);
    return {
      ...this.requirementView(r, today),
      indicatorReading: r.indicator ? readings.get(this.indicatorKey(r.indicator, r.unitId)) ?? null : null,
      canEdit: currentUnitIds() === null || r.unitId !== null,
      checks: checks.map((c) => this.checkView(c, today)),
    };
  }

  async create(dto: CreateRequirementDto) {
    const unitId = await this.resolveUnit(dto.unitId ?? null);
    const today = todayIso();
    const first = dto.firstCheckAt ? dto.firstCheckAt.slice(0, 10) : today;
    if (first > addDaysIso(today, 366)) throw new BadRequestException('A primeira verificação precisa ser dentro de um ano.');
    const created = await this.prisma.legalRequirement.create({
      data: {
        tenantId: this.tenantId(),
        unitId,
        kind: dto.kind,
        title: dto.title.trim(),
        source: dto.source.trim(),
        description: dto.description?.trim() || null,
        scope: dto.scope ?? 'EMPRESA',
        responsible: dto.responsible.trim(),
        frequencyDays: dto.frequencyDays,
        evidence: dto.evidence?.trim() || null,
        indicator: dto.indicator ?? null,
        nextCheckAt: asDate(first),
      },
      include: REQUIREMENT_INCLUDE,
    });
    return this.requirementView(created, today);
  }

  async update(id: string, dto: UpdateRequirementDto) {
    const current = await this.find(id);
    this.assertCanEdit(current);
    const unitId = dto.unitId !== undefined ? await this.resolveUnit(dto.unitId) : undefined;
    const frequencyDays = dto.frequencyDays ?? current.frequencyDays;
    // Periodicidade nova: a próxima verificação passa a contar da última feita.
    let nextCheckAt: Date | undefined;
    if (dto.nextCheckAt) {
      const next = dto.nextCheckAt.slice(0, 10);
      if (next > addDaysIso(todayIso(), MAX_RESCHEDULE_DAYS)) throw new BadRequestException('A próxima verificação precisa ser dentro de 3 anos.');
      nextCheckAt = asDate(next);
    } else if (dto.frequencyDays !== undefined && dto.frequencyDays !== current.frequencyDays && current.lastCheckAt) {
      nextCheckAt = asDate(nextCheckAfter(isoDay(current.lastCheckAt)!, frequencyDays));
    }
    const updated = await this.prisma.legalRequirement.update({
      where: { id },
      data: {
        kind: dto.kind,
        title: dto.title?.trim(),
        source: dto.source?.trim(),
        description: dto.description === undefined ? undefined : dto.description?.trim() || null,
        scope: dto.scope,
        responsible: dto.responsible?.trim(),
        frequencyDays: dto.frequencyDays,
        evidence: dto.evidence === undefined ? undefined : dto.evidence?.trim() || null,
        indicator: dto.indicator,
        unitId,
        nextCheckAt,
        isActive: dto.isActive,
      },
      include: REQUIREMENT_INCLUDE,
    });
    return this.requirementView(updated, todayIso());
  }

  /** Tira da matriz: o histórico das verificações fica guardado. */
  async remove(id: string) {
    const current = await this.find(id);
    this.assertCanEdit(current);
    await this.prisma.legalRequirement.update({ where: { id }, data: { isActive: false } });
    return { ok: true };
  }

  /**
   * Cria os requisitos sugeridos que ainda não estão na matriz (mesmo título na mesma frente),
   * todos com a primeira verificação para hoje. A empresa revisa as fontes e ajusta.
   */
  async suggest(dto: SuggestRequirementsDto) {
    const unitId = await this.resolveUnit(dto.unitId ?? null);
    const existing = await this.prisma.legalRequirement.findMany({ where: { isActive: true, unitId }, select: { title: true } });
    const titles = new Set(existing.map((e) => e.title.trim().toLowerCase()));
    const missing = SUGGESTED_REQUIREMENTS.filter((s) => !titles.has(s.title.toLowerCase()));
    if (missing.length === 0) return { created: 0 };
    const tenantId = this.tenantId();
    const today = asDate(todayIso());
    await this.prisma.legalRequirement.createMany({
      data: missing.map((s) => ({
        tenantId,
        unitId,
        kind: s.kind,
        title: s.title,
        source: s.source,
        description: s.description ?? null,
        scope: s.scope,
        responsible: dto.responsible.trim(),
        frequencyDays: s.frequencyDays,
        evidence: s.evidence,
        indicator: s.indicator ?? null,
        nextCheckAt: today,
      })),
    });
    return { created: missing.length };
  }

  // ── Verificações ──────────────────────────────────────────────────────────

  /**
   * Registra a verificação. "Atende" pede evidência (foto ou documento); "parcial" e "não atende"
   * pedem a ação corretiva com responsável e prazo. A próxima verificação passa a contar desta.
   */
  async createCheck(requirementId: string, dto: CreateCheckDto, actor: Actor) {
    const tenantId = this.tenantId();
    const r = await this.find(requirementId);
    if (!r.isActive) throw new ConflictException('Este requisito saiu da matriz.');
    const today = todayIso();
    const checkedAt = dto.checkedAt.slice(0, 10);
    if (checkedAt > today) throw new BadRequestException('A data da verificação não pode ser no futuro.');
    if (checkedAt < addDaysIso(today, -366)) throw new BadRequestException('Verificação de mais de um ano atrás: confira a data.');
    const result = dto.result as CheckResult;

    const evidenceUrls = (dto.evidenceUrls ?? []).map((url) => {
      if (!this.storage.isChecklistPhotoUrl(url, tenantId)) throw new BadRequestException('Uma foto de evidência não foi enviada por esta plataforma. Envie a foto de novo.');
      return this.storage.canonicalUrl(url);
    });
    const evidenceRef = dto.evidenceRef?.trim() || null;
    if (result === 'ATENDE' && evidenceUrls.length === 0 && !evidenceRef) {
      throw new BadRequestException('Para marcar como atendido, anexe a foto da evidência ou informe o documento que comprova.');
    }

    let action: { actionPlan: string; actionOwner: string; actionDueAt: Date } | null = null;
    if (result !== 'ATENDE') {
      const plan = dto.actionPlan?.trim() ?? '';
      const owner = dto.actionOwner?.trim() ?? '';
      const due = dto.actionDueAt?.slice(0, 10) ?? '';
      if (plan.length < 10) throw new BadRequestException('Descreva a ação corretiva (pelo menos 10 caracteres).');
      if (owner.length < 2) throw new BadRequestException('Informe o responsável pela ação corretiva.');
      if (!due) throw new BadRequestException('Informe o prazo da ação corretiva.');
      if (due < checkedAt) throw new BadRequestException('O prazo da ação precisa ser depois da verificação.');
      if (due > addDaysIso(checkedAt, 366)) throw new BadRequestException('O prazo da ação vai no máximo até um ano depois da verificação.');
      action = { actionPlan: plan, actionOwner: owner, actionDueAt: asDate(due) };
    }

    const reading = r.indicator ? (await this.readIndicators([r])).get(this.indicatorKey(r.indicator, r.unitId)) : undefined;
    const author = await this.prisma.user.findFirst({ where: { id: actor.id }, select: { name: true } });
    const created = await this.prisma.$transaction(async (tx) => {
      const check = await tx.requirementCheck.create({
        data: {
          tenantId,
          requirementId,
          checkedAt: asDate(checkedAt),
          result,
          notes: dto.notes?.trim() || null,
          evidenceUrls,
          evidenceRef,
          indicatorText: reading?.text ?? null,
          ...(action ?? {}),
          byId: actor.id,
          byName: author?.name ?? null,
        },
      });
      await this.recompute(tx, requirementId);
      return check;
    });
    return this.checkView(created, today);
  }

  /** Exclui uma verificação lançada por engano; a situação volta a ser a da anterior. */
  async removeCheck(checkId: string) {
    const check = await this.prisma.requirementCheck.findFirst({ where: { id: checkId }, select: { id: true, requirementId: true } });
    if (!check) throw new NotFoundException('Verificação não encontrada.');
    await this.prisma.$transaction(async (tx) => {
      await tx.requirementCheck.delete({ where: { id: checkId } });
      await this.recompute(tx, check.requirementId);
    });
    return { ok: true };
  }

  /** Conclui a ação corretiva, contando o que foi feito. */
  async completeAction(checkId: string, dto: CompleteActionDto, actor: Actor) {
    const check = await this.prisma.requirementCheck.findFirst({ where: { id: checkId }, select: { id: true, actionPlan: true, actionDoneAt: true } });
    if (!check) throw new NotFoundException('Verificação não encontrada.');
    if (!check.actionPlan) throw new ConflictException('Esta verificação não tem ação corretiva.');
    if (check.actionDoneAt) throw new ConflictException('Esta ação corretiva já foi concluída.');
    const author = await this.prisma.user.findFirst({ where: { id: actor.id }, select: { name: true } });
    const updated = await this.prisma.requirementCheck.update({
      where: { id: checkId },
      data: { actionDoneAt: new Date(), actionDoneNote: dto.note.trim(), actionDoneBy: author?.name ?? null },
    });
    return this.checkView(updated, todayIso());
  }

  // ── Indicadores do sistema ────────────────────────────────────────────────

  /**
   * Lê os indicadores usados pelos requisitos, um por indicador e frente (requisito da empresa toda
   * olha todos os veículos e motoristas que quem pede enxerga).
   */
  async readIndicators(requirements: Array<{ indicator: string | null; unitId: string | null }>) {
    const readings = new Map<string, IndicatorReading>();
    const wanted = new Map<string, { indicator: RequirementIndicator; unitId: string | null }>();
    for (const r of requirements) {
      if (!r.indicator) continue;
      wanted.set(this.indicatorKey(r.indicator, r.unitId), { indicator: r.indicator as RequirementIndicator, unitId: r.unitId });
    }
    let maintenance: Awaited<ReturnType<MaintenanceService['overview']>> | null = null;
    for (const [key, { indicator, unitId }] of wanted) {
      if (indicator === 'MANUTENCAO') {
        maintenance ??= await this.maintenance.overview();
        readings.set(key, this.maintenanceReading(maintenance, unitId));
      } else if (indicator === 'ELETROMECANICA') readings.set(key, await this.emReading(unitId));
      else if (indicator === 'CHECKLIST') readings.set(key, await this.checklistReading(unitId));
      else if (indicator === 'TREINAMENTOS') readings.set(key, await this.trainingReading(unitId));
    }
    return readings;
  }

  private vehicleWhere(unitId: string | null) {
    return { isActive: true, ...(unitId ? { fleet: { unitId } } : {}) };
  }

  private async emReading(unitId: string | null): Promise<IndicatorReading> {
    const today = asDate(todayIso());
    const where = this.vehicleWhere(unitId);
    const [total, expired, missing] = await Promise.all([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.count({ where: { ...where, emExpiresAt: { lt: today } } }),
      this.prisma.vehicle.count({ where: { ...where, emExpiresAt: null } }),
    ]);
    if (total === 0) return { indicator: 'ELETROMECANICA', level: 'SEM_DADOS', text: 'Nenhum veículo ativo.' };
    const ok = total - expired - missing;
    const parts = [`${ok} de ${total} veículos com o laudo eletromecânico em dia`];
    if (expired) parts.push(`${expired} vencido${expired > 1 ? 's' : ''}`);
    if (missing) parts.push(`${missing} sem registro`);
    return { indicator: 'ELETROMECANICA', level: expired ? 'FALHA' : missing ? 'ALERTA' : 'OK', text: parts.join(' · ') };
  }

  private async checklistReading(unitId: string | null): Promise<IndicatorReading> {
    const now = Date.now();
    const vehicles = await this.prisma.vehicle.findMany({ where: this.vehicleWhere(unitId), select: { id: true } });
    if (vehicles.length === 0) return { indicator: 'CHECKLIST', level: 'SEM_DADOS', text: 'Nenhum veículo ativo.' };
    const ids = vehicles.map((v) => v.id);
    const [day, week] = await Promise.all([
      this.prisma.checklist.groupBy({ by: ['vehicleId'], where: { vehicleId: { in: ids }, completedAt: { gte: new Date(now - 24 * HOUR) } } }),
      this.prisma.checklist.groupBy({ by: ['vehicleId'], where: { vehicleId: { in: ids }, completedAt: { gte: new Date(now - 7 * 24 * HOUR) } } }),
    ]);
    const stale = vehicles.length - week.length;
    const parts = [`${day.length} de ${vehicles.length} veículos inspecionados nas últimas 24 h`];
    if (stale) parts.push(`${stale} sem inspeção há mais de 7 dias`);
    return { indicator: 'CHECKLIST', level: stale ? 'FALHA' : day.length < vehicles.length ? 'ALERTA' : 'OK', text: parts.join(' · ') };
  }

  private maintenanceReading(overview: Awaited<ReturnType<MaintenanceService['overview']>>, unitId: string | null): IndicatorReading {
    if (overview.plans === 0) return { indicator: 'MANUTENCAO', level: 'SEM_DADOS', text: 'Nenhum plano de manutenção cadastrado.' };
    const rows = unitId ? overview.vehicles.filter((v) => v.fleet?.unit?.id === unitId) : overview.vehicles;
    if (rows.length === 0) return { indicator: 'MANUTENCAO', level: 'SEM_DADOS', text: 'Nenhum veículo ativo.' };
    const overdue = rows.filter((v) => v.state === 'VENCIDA').length;
    const upcoming = rows.filter((v) => v.state === 'PROXIMA').length;
    const parts = [`${rows.length - overdue} de ${rows.length} veículos sem manutenção vencida`];
    if (overdue) parts.push(`${overdue} vencida${overdue > 1 ? 's' : ''}`);
    if (upcoming) parts.push(`${upcoming} perto de vencer`);
    return { indicator: 'MANUTENCAO', level: overdue ? 'FALHA' : upcoming ? 'ALERTA' : 'OK', text: parts.join(' · ') };
  }

  /** Motoristas ativos com integração (empresa ou cliente) ou algum treinamento vencido. */
  private async trainingReading(unitId: string | null): Promise<IndicatorReading> {
    const today = todayIso();
    const employees = await this.prisma.employee.findMany({
      where: { isActive: true, ...(unitId ? { units: { some: { unitId } } } : {}) },
      select: {
        companyIntegrationExpiresAt: true,
        clientIntegrationExpiresAt: true,
        trainings: { select: { name: true, expiresAt: true } },
      },
    });
    if (employees.length === 0) return { indicator: 'TREINAMENTOS', level: 'SEM_DADOS', text: 'Nenhum colaborador ativo.' };
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    let expired = 0;
    let soon = 0;
    const soonLimit = addDaysIso(today, 30);
    for (const e of employees) {
      // Treinamento renovado vira outro registro com o mesmo nome: vale a validade mais longa.
      const latest = new Map<string, string | null>();
      for (const t of e.trainings) {
        const key = t.name.trim().toLowerCase();
        const exp = day(t.expiresAt);
        const prev = latest.get(key);
        if (prev === undefined || (prev !== null && (exp === null || exp > prev))) latest.set(key, exp);
      }
      const dates = [day(e.companyIntegrationExpiresAt), day(e.clientIntegrationExpiresAt), ...latest.values()].filter((d): d is string => !!d);
      if (dates.some((d) => d < today)) expired++;
      else if (dates.some((d) => d <= soonLimit)) soon++;
    }
    const parts = [`${employees.length - expired} de ${employees.length} colaboradores com integração e treinamentos em dia`];
    if (expired) parts.push(`${expired} com vencido`);
    if (soon) parts.push(`${soon} vencendo em 30 dias`);
    return { indicator: 'TREINAMENTOS', level: expired ? 'FALHA' : soon ? 'ALERTA' : 'OK', text: parts.join(' · ') };
  }

  // ── Apoio ─────────────────────────────────────────────────────────────────

  private indicatorKey(indicator: string, unitId: string | null) {
    return `${indicator}:${unitId ?? '*'}`;
  }

  private summarize(
    items: Array<{ schedule: { state: string }; lastResult: string | null }>,
    openActions: Array<{ actionDueAt: Date | null }>,
    today: string,
  ) {
    return {
      total: items.length,
      atende: items.filter((i) => i.lastResult === 'ATENDE').length,
      parcial: items.filter((i) => i.lastResult === 'PARCIAL').length,
      naoAtende: items.filter((i) => i.lastResult === 'NAO_ATENDE').length,
      naoVerificado: items.filter((i) => !i.lastResult).length,
      atrasadas: items.filter((i) => i.schedule.state === 'ATRASADA').length,
      venceEmBreve: items.filter((i) => i.schedule.state === 'VENCE_EM_BREVE').length,
      acoesAbertas: openActions.length,
      acoesAtrasadas: openActions.filter((a) => actionOverdue(a.actionDueAt, today)).length,
    };
  }

  private requirementView<T extends { nextCheckAt: Date; lastCheckAt: Date | null; frequencyDays: number }>(r: T, today: string) {
    return {
      ...r,
      nextCheckAt: isoDay(r.nextCheckAt)!,
      lastCheckAt: isoDay(r.lastCheckAt),
      schedule: scheduleStatus(r.nextCheckAt, r.frequencyDays, today),
      warnDays: warnDaysFor(r.frequencyDays),
    };
  }

  private actionView<T extends { checkedAt: Date; actionDueAt: Date | null }>(a: T, today: string) {
    return { ...a, checkedAt: isoDay(a.checkedAt)!, actionDueAt: isoDay(a.actionDueAt), overdue: actionOverdue(a.actionDueAt, today) };
  }

  private checkView<T extends { checkedAt: Date; actionDueAt: Date | null; actionDoneAt: Date | null; actionPlan: string | null }>(c: T, today: string) {
    return { ...c, checkedAt: isoDay(c.checkedAt)!, actionDueAt: isoDay(c.actionDueAt), actionOverdue: !!c.actionPlan && !c.actionDoneAt && actionOverdue(c.actionDueAt, today) };
  }

  /** Última verificação de cada requisito (para a matriz e o relatório). */
  private async lastChecks(ids: string[]) {
    const map = new Map<string, { id: string; checkedAt: string; result: string; byName: string | null; evidenceRef: string | null; evidenceCount: number; notes: string | null }>();
    if (ids.length === 0) return map;
    const checks = await this.prisma.requirementCheck.findMany({
      where: { requirementId: { in: ids } },
      orderBy: [{ checkedAt: 'desc' }, { createdAt: 'desc' }],
      distinct: ['requirementId'],
      select: { id: true, requirementId: true, checkedAt: true, result: true, byName: true, evidenceRef: true, evidenceUrls: true, notes: true },
    });
    for (const c of checks) {
      map.set(c.requirementId, { id: c.id, checkedAt: isoDay(c.checkedAt)!, result: c.result, byName: c.byName, evidenceRef: c.evidenceRef, evidenceCount: c.evidenceUrls.length, notes: c.notes });
    }
    return map;
  }

  /** Situação do requisito = a da verificação mais recente; sem nenhuma, volta a "a verificar hoje". */
  private async recompute(tx: Tx, requirementId: string) {
    const [requirement, latest] = await Promise.all([
      tx.legalRequirement.findFirst({ where: { id: requirementId }, select: { frequencyDays: true, createdAt: true } }),
      tx.requirementCheck.findFirst({ where: { requirementId }, orderBy: [{ checkedAt: 'desc' }, { createdAt: 'desc' }], select: { checkedAt: true, result: true } }),
    ]);
    if (!requirement) return;
    if (!latest) {
      await tx.legalRequirement.update({ where: { id: requirementId }, data: { lastCheckAt: null, lastResult: null, nextCheckAt: asDate(todayIso()) } });
      return;
    }
    const last = isoDay(latest.checkedAt)!;
    await tx.legalRequirement.update({
      where: { id: requirementId },
      data: { lastCheckAt: latest.checkedAt, lastResult: latest.result, nextCheckAt: asDate(nextCheckAfter(last, requirement.frequencyDays)) },
    });
  }

  private async find(id: string) {
    const r = await this.prisma.legalRequirement.findFirst({ where: { id } });
    if (!r) throw new NotFoundException('Requisito não encontrado.');
    return r;
  }

  private assertCanEdit(r: { unitId: string | null }) {
    if (r.unitId === null && currentUnitIds() !== null) {
      throw new ForbiddenException('Este requisito vale para a empresa toda. Só o administrador pode alterá-lo.');
    }
  }

  /** Frente do requisito: precisa estar nas frentes de quem pede. Vazio (empresa toda): só quem vê todas. */
  private async resolveUnit(unitId: string | null): Promise<string | null> {
    if (unitId === null) {
      if (currentUnitIds() !== null) throw new ForbiddenException('Escolha a frente de trabalho do requisito. Só o administrador cadastra requisitos da empresa toda.');
      return null;
    }
    const unit = await this.prisma.unit.findFirst({ where: { id: unitId }, select: { id: true } });
    if (!unit) throw new BadRequestException('Frente de trabalho não encontrada.');
    return unit.id;
  }

  private tenantId(): string {
    const tenantId = ClsServiceManager.getClsService()?.get<string>('tenantId');
    if (!tenantId) throw new ForbiddenException('Sessão sem empresa associada.');
    return tenantId;
  }
}

