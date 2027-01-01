import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { scheduleTabVisibleInApp, scheduleVisibleInApp } from '../company/company-settings';
import { localDay } from '../route/route-rules';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { DAMAGE_CATEGORIES, type DamageCategory } from './field-reports';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { AssignmentService } from '../assignment/assignment';
import { ExtraShiftService } from '../assignment/extra-shift';
import { BreathService } from '../breath/breath.service';
import { effectiveVehicleStatus, emStatus } from '../electromechanical/em-rules';

/** NCs que ainda exigem atenção no veículo (as mesmas usadas na regra de reincidência). */
export const ACTIVE_NC_STATUSES = ['OPEN', 'IN_PROGRESS'];

const VEHICLE_SELECT = {
  id: true,
  plate: true,
  prefix: true,
  brand: true,
  model: true,
  year: true,
  status: true,
  mileage: true,
  qrCode: true,
  // Eletromecânica vencida bloqueia o veículo no app (situação efetiva, ver withEffectiveStatus).
  emExpiresAt: true,
  emReleasedUntil: true,
  // Documentos com validade (o app avisa vencido ou perto de vencer na situação do veículo).
  crlvExpiresAt: true,
  insuranceExpiresAt: true,
  tachographExpiresAt: true,
  // unitId: contrato do veículo (o app filtra os checklists por ele).
  fleet: { select: { id: true, name: true, unitId: true, unit: { select: { name: true } } } },
} as const;

/**
 * Situação que o motorista vê: a das NCs, ou Bloqueado se a inspeção eletromecânica venceu sem
 * liberação. As datas da eletromecânica vão juntas (o app antigo ignora os campos novos).
 */
function withEffectiveStatus<T extends { status: string; emExpiresAt: Date | null; emReleasedUntil: Date | null }>(vehicle: T) {
  const { emExpiresAt, emReleasedUntil, ...rest } = vehicle;
  const em = emStatus(emExpiresAt, emReleasedUntil);
  return { ...rest, status: effectiveVehicleStatus(vehicle.status, em), electromechanical: em };
}

const NC_SELECT = {
  id: true,
  vehicleId: true,
  itemId: true,
  status: true,
  severity: true,
  notes: true,
  occurrences: true,
  lastOccurrenceAt: true,
  createdAt: true,
  item: { select: { text: true, isCritical: true } },
  source: true,
  reportCategory: true,
  reportText: true,
} as const;

/**
 * NC como o app recebe. A avaria relatada no app não tem item de checklist: o app (inclusive as versões antigas)
 * espera itemId e item, então vão um id que não casa com nenhum item e o tipo da avaria como texto.
 */
export function ncForApp<T extends { id: string; itemId: string | null; severity: string; notes: string | null; item: { text: string; isCritical: boolean } | null; source: string; reportCategory: string | null; reportText: string | null }>(nc: T) {
  const { source, reportCategory, reportText, ...rest } = nc;
  if (source !== 'RELATO') return rest;
  const category = DAMAGE_CATEGORIES[reportCategory as DamageCategory] ?? 'Avaria';
  return {
    ...rest,
    itemId: rest.itemId ?? `relato-${nc.id}`,
    item: rest.item ?? { text: `Avaria relatada: ${category}`, isCritical: nc.severity === 'CRITICAL' },
    notes: rest.notes ?? reportText,
  };
}

/**
 * Leitura de dados para o app operacional.
 * O isolamento por empresa vem do PrismaService (tenantId do token).
 */
@Injectable()
export class MobileService {
  constructor(
    private readonly prisma: PrismaService,
    // Opcional: sem ele (testes), os veículos vão sem a situação de manutenção.
    @Optional() private readonly maintenance?: MaintenanceService,
    @Optional() private readonly assignments?: AssignmentService,
    @Optional() private readonly extraShifts?: ExtraShiftService,
    @Optional() private readonly breath?: BreathService,
  ) {}

  /** Pacote que o app baixa com internet para conseguir operar offline. */
  async bootstrap(userId?: string) {
    const [templates, vehicles, openNcs, workFronts] = await Promise.all([
      this.prisma.template.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
          version: true,
          updatedAt: true,
          askOdometer: true,
          formVersion: true,
          formUpdatedAt: true,
          // Contratos do modelo: o app só oferece o checklist nos veículos desses contratos.
          allUnits: true,
          units: { select: { unitId: true } },
          categories: {
            where: { isActive: true },
            orderBy: { order: 'asc' },
            select: {
              id: true,
              name: true,
              order: true,
              items: {
                where: { isActive: true },
                orderBy: { order: 'asc' },
                select: {
                  id: true,
                  text: true,
                  type: true,
                  isRequired: true,
                  isCritical: true,
                  photoRequirement: true,
                  order: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.vehicle.findMany({
        // Veículo de frota inativa (arquivada) não aparece no app.
        where: { isActive: true, fleet: { isActive: true } },
        orderBy: { plate: 'asc' },
        select: VEHICLE_SELECT,
      }),
      this.prisma.nonConformity.findMany({
        where: { status: { in: ACTIVE_NC_STATUSES }, vehicle: { isActive: true } },
        orderBy: { createdAt: 'desc' },
        select: NC_SELECT,
      }),
      // Frentes de trabalho ativas dos contratos do motorista: ele escolhe uma ao iniciar a rota.
      this.prisma.workFront.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, unitId: true } }),
    ]);

    // Última inspeção de cada veículo: o motorista vê se alguém já inspecionou hoje.
    const last = await this.lastInspections(vehicles.map((vehicle) => vehicle.id));
    // Manutenção vencida ou próxima de cada veículo (o motorista vê antes de sair). Falha aqui não derruba o pacote.
    const maintenance = this.maintenance
      ? await this.maintenance.alertsForVehicles(vehicles.map((v) => ({ id: v.id, mileage: v.mileage, fleetId: v.fleet.id }))).catch(() => new Map())
      : new Map();
    // CNH de quem está logado (o app avisa vencida ou perto de vencer).
    const driver = userId ? await this.driverInfo(userId) : null;
    // A escala só vai para o app com a função Escala ligada e o mês lançado pelo gestor ("Lançar no app").
    const { today: showSchedule, tab: showScheduleTab } = userId ? await this.scheduleVisible(userId).catch(() => ({ today: false, tab: false })) : { today: false, tab: false };
    // Escala de hoje do motorista (o app mostra e já preenche a rota). Falha aqui não derruba o pacote.
    const assignment = showSchedule && userId && this.assignments ? await this.assignments.todayFor(userId).catch(() => null) : null;
    // Escalado, de folga ou sem escala hoje, e o aviso de trabalho fora da escala (com quem pode liberar).
    // Com o mês de hoje ou um seguinte lançado: a situação de hoje e o amanhã (a API decide o que cada um mostra).
    const workStatus = (showSchedule || showScheduleTab) && userId && this.extraShifts ? await this.extraShifts.workStatusFor(userId).catch(() => null) : null;
    // Bafômetro do início do turno (nulo: função desligada ou login sem colaborador). Falha aqui não derruba o pacote.
    const breath = userId && this.breath ? await this.breath.forApp(userId).catch(() => null) : null;
    return {
      serverTime: new Date().toISOString(),
      breath,
      driver,
      assignment,
      workStatus,
      // O app mostra a aba Escala quando o mês de hoje ou um mês seguinte foi lançado (o mês que vem, lançado antes de
      // começar, já aparece na semana).
      scheduleVisible: showScheduleTab,
      templates,
      vehicles: vehicles.map((vehicle) => ({
        ...withEffectiveStatus(vehicle),
        lastInspection: last.get(vehicle.id) ?? null,
        maintenance: maintenance.get(vehicle.id) ?? null,
      })),
      openNcs: openNcs.map(ncForApp),
      workFronts,
    };
  }

  /**
   * Escala no app para este login: [today] o mês de hoje está lançado (turno e folga de hoje); [tab] a aba Escala
   * aparece (o mês de hoje ou um seguinte está lançado).
   */
  private async scheduleVisible(userId: string): Promise<{ today: boolean; tab: boolean }> {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { tenantId: true } });
    const day = localDay(new Date(), dashboardTimeZone());
    const [today, tab] = await Promise.all([
      scheduleVisibleInApp(this.prisma as never, account?.tenantId, day),
      scheduleTabVisibleInApp(this.prisma as never, account?.tenantId, day),
    ]);
    return { today, tab: today || tab };
  }

  private async driverInfo(userId: string) {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { avatar: true, employee: { select: { cnhCategory: true, cnhExpiresAt: true, avatar: true } } } });
    const employee = account?.employee;
    if (!employee) return null;
    return { avatar: account.avatar ?? employee.avatar, cnhCategory: employee.cnhCategory, cnhExpiresAt: employee.cnhExpiresAt?.toISOString().slice(0, 10) ?? null };
  }

  /**
   * Última inspeção concluída de cada veículo (data e motorista). Duas consultas leves: o máximo por
   * veículo (groupBy) e depois só essas inspeções. Já filtradas pela empresa e pelos contratos de quem pede.
   */
  private async lastInspections(vehicleIds: string[]): Promise<Map<string, { completedAt: string; driverName: string | null }>> {
    const result = new Map<string, { completedAt: string; driverName: string | null }>();
    if (vehicleIds.length === 0) return result;
    const maxes = await this.prisma.checklist.groupBy({
      by: ['vehicleId'],
      where: { vehicleId: { in: vehicleIds }, completedAt: { not: null } },
      _max: { completedAt: true },
    });
    const pairs = maxes
      .filter((row) => row._max.completedAt)
      .map((row) => ({ vehicleId: row.vehicleId, completedAt: row._max.completedAt as Date }));
    if (pairs.length === 0) return result;
    const rows = await this.prisma.checklist.findMany({
      where: { OR: pairs },
      select: { vehicleId: true, completedAt: true, driver: { select: { name: true } } },
    });
    for (const row of rows) {
      if (!row.completedAt || result.has(row.vehicleId)) continue;
      result.set(row.vehicleId, { completedAt: row.completedAt.toISOString(), driverName: row.driver?.name ?? null });
    }
    return result;
  }

  /** Veículo lido pelo QR Code, com as NCs ativas para o alerta antes do checklist. */
  async findVehicleByQrCode(qrCode: string) {
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { qrCode, isActive: true, fleet: { isActive: true } },
      select: VEHICLE_SELECT,
    });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado para este QR Code.');
    return { ...withEffectiveStatus(vehicle), openNcs: await this.activeNcs(vehicle.id) };
  }

  async findVehicleOpenNcs(vehicleId: string) {
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: vehicleId, isActive: true },
      select: { id: true },
    });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado ou inativo.');
    return this.activeNcs(vehicle.id);
  }

  private async activeNcs(vehicleId: string) {
    const ncs = await this.prisma.nonConformity.findMany({
      where: { vehicleId, status: { in: ACTIVE_NC_STATUSES } },
      orderBy: { createdAt: 'desc' },
      select: NC_SELECT,
    });
    return ncs.map(ncForApp);
  }
}
