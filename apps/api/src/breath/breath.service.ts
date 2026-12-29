import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { resolveReportRange } from '../dashboard/report-period';
import { dashboardTimeZone, startOfDayInTimeZone } from '../dashboard/time-zone';
import { PrismaService } from '../prisma/prisma.service';
import { localDay } from '../route/route-rules';
import { StorageService } from '../storage/storage.service';
import { BreathCorrectionDto, BreathDecisionDto, BreathDeviceDto, BreathQueryDto, BreathTestDto } from './breath.dto';
import { RETEST_MINUTES, breathState, breathStatus, type BreathMoment } from './breath-rules';

const HOUR = 3_600_000;
/** Tolerância para o relógio do celular adiantado. */
const FUTURE_TOLERANCE_MS = 10 * 60_000;
/** Registros por consulta. Acima disso, o relatório avisa que foi cortado (ficam os mais recentes). */
export const MAX_BREATH_ROWS = 5000;

const SETTINGS = { breathEnabled: true, breathEnabledAt: true, breathLimit: true, breathValidHours: true, breathBlockRoute: true } as const;
const TEST_INCLUDE = {
  driver: { select: { id: true, name: true, matricula: true, units: { select: { unit: { select: { id: true, name: true } } } } } },
  device: { select: { id: true, brand: true, model: true, serialNumber: true, calibrationExpiresAt: true } },
} as const;
type TestRow = Prisma.BreathTestGetPayload<{ include: typeof TEST_INCLUDE }>;

export const deviceLabel = (d: { brand: string; model: string | null; serialNumber: string }) => `${[d.brand, d.model].filter(Boolean).join(' ')} · ${d.serialNumber}`;
const dayOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

@Injectable()
export class BreathService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly storage: StorageService,
  ) {}

  private tenantId(): string {
    const id = this.cls.get<string>('tenantId');
    if (!id) throw new ForbiddenException('Contexto de empresa ausente.');
    return id;
  }

  private settings() {
    return this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tenantId() }, select: SETTINGS });
  }

  private async employeeId(userId: string): Promise<string | null> {
    return (await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } }))?.employeeId ?? null;
  }

  // ── Aplicativo ────────────────────────────────────────────────────────────

  /** O que o app precisa para funcionar sem internet: regras, aparelhos e os próprios testes ainda válidos. */
  async forApp(userId: string, now = new Date()) {
    const [settings, driverId] = await Promise.all([this.settings(), this.employeeId(userId)]);
    if (!settings.breathEnabled || !driverId) return null;
    const today = localDay(now, dashboardTimeZone());
    const [devices, tests] = await Promise.all([
      this.prisma.breathDevice.findMany({ where: { isActive: true }, orderBy: [{ brand: 'asc' }, { serialNumber: 'asc' }] }),
      this.prisma.breathTest.findMany({ where: { driverId, testedAt: { gte: new Date(now.getTime() - settings.breathValidHours * HOUR) } }, orderBy: { testedAt: 'asc' } }),
    ]);
    return {
      limitMgL: settings.breathLimit,
      validHours: settings.breathValidHours,
      blockRoute: settings.breathBlockRoute,
      devices: devices.map((d) => ({ id: d.id, label: deviceLabel(d), calibrationExpired: !!d.calibrationExpiresAt && dayOf(d.calibrationExpiresAt)! < today })),
      tests: tests.map((t) => ({ clientId: t.clientId, status: t.status, resultMgL: t.resultMgL, testedAt: t.testedAt.toISOString(), decision: t.decision, decidedAt: t.decidedAt?.toISOString() ?? null })),
    };
  }

  async uploadPhoto(file: { buffer: Buffer; mimetype: string }) {
    return { photoKey: await this.storage.uploadBreathPhoto(file.buffer, file.mimetype, this.tenantId()) };
  }

  /** Grava uma vez por clientId. A situação é calculada aqui, com o limite da empresa. */
  async save(dto: BreathTestDto, user: { id: string; deviceInfo?: string }) {
    const tenantId = this.tenantId();
    const testedAt = new Date(dto.testedAt);
    if (testedAt.getTime() - Date.now() > FUTURE_TOLERANCE_MS) throw new BadRequestException('A data está no futuro. Confira a data e a hora do celular.');
    const driverId = await this.employeeId(user.id);
    if (!driverId) throw new BadRequestException('Seu usuário não está vinculado a um colaborador. Peça ao gestor para fazer o vínculo.');
    const existing = await this.prisma.breathTest.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true, driverId: true, status: true } });
    if (existing) return this.duplicate(existing, dto.clientId, driverId);

    const employee = await this.prisma.employee.findFirst({ where: { id: driverId, isActive: true }, select: { id: true } });
    if (!employee) throw new ForbiddenException('Seu cadastro de colaborador está inativo. Procure o gestor.');
    // Aparelho desativado depois do teste (feito sem internet) ainda vale.
    if (dto.deviceId && !(await this.prisma.breathDevice.findFirst({ where: { id: dto.deviceId }, select: { id: true } }))) throw new BadRequestException('Aparelho não encontrado. Atualize os dados do aplicativo.');
    for (const key of [dto.photoKey, dto.signatureKey]) {
      if (key && !this.storage.isBreathPhotoKey(key, tenantId)) throw new BadRequestException('A foto ou a assinatura não foi enviada por esta plataforma. Envie de novo.');
    }

    const { breathLimit } = await this.settings();
    if (!dto.reason) {
      const early = await this.prisma.breathTest.findFirst({
        where: { driverId, status: 'ACIMA', testedAt: { gt: new Date(testedAt.getTime() - RETEST_MINUTES * 60_000), lte: testedAt } },
        select: { id: true },
      });
      if (early) throw new BadRequestException(`Espere ${RETEST_MINUTES} minutos depois do último teste para repetir.`);
    }
    try {
      const test = await this.prisma.breathTest.create({
        data: {
          tenantId,
          driverId,
          clientId: dto.clientId,
          deviceId: dto.deviceId ?? null,
          status: dto.reason ? 'NAO_REALIZADO' : breathStatus(dto.resultMgL!, breathLimit),
          resultMgL: dto.reason ? null : dto.resultMgL!,
          limitMgL: breathLimit,
          testNumber: dto.testNumber || null,
          reason: dto.reason ?? null,
          note: dto.note || null,
          photoKey: dto.photoKey ?? null,
          signatureKey: dto.signatureKey,
          deviceInfo: user.deviceInfo?.slice(0, 200) ?? null,
          testedAt,
        },
      });
      return { result: 'CREATED' as const, clientId: dto.clientId, status: test.status };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const again = await this.prisma.breathTest.findFirst({ where: { tenantId, clientId: dto.clientId }, select: { id: true, driverId: true, status: true } });
        if (again) return this.duplicate(again, dto.clientId, driverId);
      }
      throw error;
    }
  }

  private duplicate(existing: { driverId: string; status: string }, clientId: string, driverId: string) {
    if (existing.driverId !== driverId) throw new ForbiddenException('Este teste pertence a outro motorista.');
    return { result: 'DUPLICATE' as const, clientId, status: existing.status };
  }

  // ── Portal ────────────────────────────────────────────────────────────────

  private view(t: TestRow) {
    const zone = dashboardTimeZone();
    const calibration = dayOf(t.device?.calibrationExpiresAt ?? null);
    return {
      id: t.id,
      status: t.status,
      resultMgL: t.resultMgL,
      limitMgL: t.limitMgL,
      testNumber: t.testNumber,
      reason: t.reason,
      note: t.note,
      day: localDay(t.testedAt, zone),
      testedAt: t.testedAt.toISOString(),
      receivedAt: t.createdAt.toISOString(),
      driver: { id: t.driver.id, name: t.driver.name, matricula: t.driver.matricula },
      contracts: t.driver.units.map((u) => u.unit.name),
      device: t.device ? { id: t.device.id, label: deviceLabel(t.device) } : null,
      // Calibração vencida no dia do teste (pela validade cadastrada hoje).
      calibrationExpired: !!calibration && calibration < localDay(t.testedAt, zone),
      hasPhoto: !!t.photoKey,
      hasSignature: !!t.signatureKey,
      decision: t.decision,
      decidedByName: t.decidedByName,
      decidedAt: t.decidedAt?.toISOString() ?? null,
      decisionNote: t.decisionNote,
      originalResult: t.originalResult,
      editedByName: t.editedByName,
      editedAt: t.editedAt?.toISOString() ?? null,
      editNote: t.editNote,
    };
  }

  /** Testes do período e as saídas para rota sem o motorista estar liberado pelo bafômetro. */
  async report(query: BreathQueryDto, now = new Date()) {
    const settings = await this.settings();
    const range = resolveReportRange(query, now, dashboardTimeZone());
    const driver: Prisma.EmployeeWhereInput | undefined = query.unitId ? { units: { some: { unitId: query.unitId } } } : undefined;
    const period = { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) };
    const rows = await this.prisma.breathTest.findMany({ where: { testedAt: period, ...(driver ? { driver } : {}) }, orderBy: { testedAt: 'desc' }, take: MAX_BREATH_ROWS + 1, include: TEST_INCLUDE });
    const truncated = rows.length > MAX_BREATH_ROWS;
    const tests = rows.slice(0, MAX_BREATH_ROWS);
    return { settings: this.publicSettings(settings), maxRows: MAX_BREATH_ROWS, truncated, tests: tests.map((t) => this.view(t)), departures: await this.departures(settings, period, driver) };
  }

  private publicSettings(s: { breathEnabled: boolean; breathLimit: number; breathValidHours: number; breathBlockRoute: boolean }) {
    return { enabled: s.breathEnabled, limitMgL: s.breathLimit, validHours: s.breathValidHours, blockRoute: s.breathBlockRoute };
  }

  /** Primeira saída de cada motorista no dia, quando ele não estava liberado pelo bafômetro. Só desde que a função foi ligada. */
  private async departures(settings: { breathEnabled: boolean; breathEnabledAt: Date | null; breathValidHours: number }, period: { gte?: Date; lt?: Date }, driver?: Prisma.EmployeeWhereInput) {
    if (!settings.breathEnabled || !settings.breathEnabledAt) return [];
    const from = period.gte && period.gte > settings.breathEnabledAt ? period.gte : settings.breathEnabledAt;
    const legs = await this.prisma.routeLeg.findMany({
      where: { kind: 'IDA', startedAt: { gte: from, ...(period.lt ? { lt: period.lt } : {}) }, ...(driver ? { driver } : {}) },
      orderBy: { startedAt: 'desc' },
      take: MAX_BREATH_ROWS,
      select: { id: true, startedAt: true, driverId: true, driver: { select: { id: true, name: true, matricula: true, units: { select: { unit: { select: { name: true } } } } } }, vehicle: { select: { plate: true, prefix: true } } },
    });
    if (!legs.length) return [];
    legs.reverse();
    const tests = await this.prisma.breathTest.findMany({
      where: { driverId: { in: [...new Set(legs.map((l) => l.driverId))] }, testedAt: { gte: new Date(legs[0].startedAt.getTime() - settings.breathValidHours * HOUR), lte: legs[legs.length - 1].startedAt } },
      select: { driverId: true, status: true, testedAt: true, decision: true, decidedAt: true },
    });
    const byDriver = new Map<string, BreathMoment[]>();
    for (const t of tests) byDriver.set(t.driverId, [...(byDriver.get(t.driverId) ?? []), t]);
    const zone = dashboardTimeZone();
    const seen = new Set<string>();
    const out: { id: string; day: string; startedAt: string; state: 'BLOQUEADO' | 'PENDENTE'; driver: { id: string; name: string; matricula: string | null }; contracts: string[]; vehicle: { plate: string; prefix: string | null } }[] = [];
    for (const leg of legs) {
      const state = breathState(byDriver.get(leg.driverId) ?? [], leg.startedAt, settings.breathValidHours);
      const day = localDay(leg.startedAt, zone);
      const key = `${leg.driverId}|${day}|${state}`;
      if (state === 'OK' || seen.has(key)) continue;
      seen.add(key);
      out.push({ id: leg.id, day, startedAt: leg.startedAt.toISOString(), state, driver: { id: leg.driver.id, name: leg.driver.name, matricula: leg.driver.matricula }, contracts: leg.driver.units.map((u) => u.unit.name), vehicle: leg.vehicle });
    }
    return out;
  }

  /** Hoje: quem está na escala, saiu para rota ou fez o teste, com a situação de cada um. */
  async today(now = new Date()) {
    const settings = await this.settings();
    const zone = dashboardTimeZone();
    const day = localDay(now, zone);
    const start = startOfDayInTimeZone(now, zone);
    const from = new Date(Math.min(start.getTime(), now.getTime() - settings.breathValidHours * HOUR));
    const driverSelect = { select: { id: true, name: true, matricula: true } } as const;
    const [assignments, legs, tests] = await Promise.all([
      this.prisma.assignment.findMany({ where: { day: new Date(`${day}T00:00:00Z`) }, select: { shiftStart: true, driver: driverSelect } }),
      this.prisma.routeLeg.findMany({ where: { kind: 'IDA', startedAt: { gte: start } }, orderBy: { startedAt: 'asc' }, select: { startedAt: true, driver: driverSelect } }),
      this.prisma.breathTest.findMany({ where: { testedAt: { gte: from } }, orderBy: { testedAt: 'asc' }, include: TEST_INCLUDE }),
    ]);
    const people = new Map<string, { driver: { id: string; name: string; matricula: string | null }; shiftStart: string | null; departedAt: string | null; tests: TestRow[] }>();
    const person = (driver: { id: string; name: string; matricula: string | null }) => {
      const found = people.get(driver.id) ?? { driver: { id: driver.id, name: driver.name, matricula: driver.matricula }, shiftStart: null, departedAt: null, tests: [] };
      people.set(driver.id, found);
      return found;
    };
    for (const a of assignments) person(a.driver).shiftStart = a.shiftStart;
    for (const l of legs) person(l.driver).departedAt ??= l.startedAt.toISOString();
    for (const t of tests) person(t.driver).tests.push(t);
    const order = { BLOQUEADO: 0, PENDENTE: 1, OK: 2 };
    const items = [...people.values()]
      .map((p) => {
        const last = p.tests.at(-1);
        return { driver: p.driver, shiftStart: p.shiftStart, departedAt: p.departedAt, state: breathState(p.tests, now, settings.breathValidHours), last: last ? this.view(last) : null };
      })
      .sort((a, b) => order[a.state] - order[b.state] || (a.shiftStart ?? '99').localeCompare(b.shiftStart ?? '99') || a.driver.name.localeCompare(b.driver.name));
    return { settings: this.publicSettings(settings), day, items };
  }

  /** Registros que esperam decisão do gestor (sino do portal). */
  async pending() {
    if (!(await this.settings()).breathEnabled) return [];
    const rows = await this.prisma.breathTest.findMany({
      where: { status: { in: ['ACIMA', 'NAO_REALIZADO'] }, decision: null, createdAt: { gte: new Date(Date.now() - 7 * 24 * HOUR) } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, createdAt: true, driver: { select: { name: true } } },
    });
    return rows.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), driverName: r.driver.name }));
  }

  async image(id: string, kind: 'photo' | 'signature') {
    const test = await this.prisma.breathTest.findFirst({ where: { id }, select: { photoKey: true, signatureKey: true } });
    const key = kind === 'photo' ? test?.photoKey : test?.signatureKey;
    const file = key ? await this.storage.getBreathPhoto(key, this.tenantId()) : null;
    if (!file) throw new NotFoundException('Foto não encontrada.');
    return file;
  }

  /** Carrega o teste para o gestor decidir ou corrigir. Ninguém decide sobre o próprio teste. */
  private async managed(id: string, userId: string) {
    const [test, user] = await Promise.all([
      this.prisma.breathTest.findFirst({ where: { id } }),
      this.prisma.user.findFirst({ where: { id: userId }, select: { name: true, employeeId: true } }),
    ]);
    if (!test) throw new NotFoundException('Teste não encontrado.');
    if (user?.employeeId === test.driverId) throw new ForbiddenException('O teste é seu: outra pessoa precisa decidir ou corrigir.');
    return { test, userName: user?.name ?? 'Gestor' };
  }

  async decide(id: string, dto: BreathDecisionDto, userId: string) {
    const { test, userName } = await this.managed(id, userId);
    if (test.status === 'APROVADO') throw new BadRequestException('Teste aprovado não precisa de decisão.');
    const saved = await this.prisma.breathTest.update({
      where: { id },
      data: { decision: dto.decision, decisionNote: dto.note, decidedById: userId, decidedByName: userName, decidedAt: new Date() },
      include: TEST_INCLUDE,
    });
    return this.view(saved);
  }

  async correct(id: string, dto: BreathCorrectionDto, userId: string) {
    const { test, userName } = await this.managed(id, userId);
    if (test.resultMgL == null) throw new BadRequestException('Este registro não tem resultado para corrigir.');
    if (test.resultMgL === dto.resultMgL) throw new BadRequestException('O resultado informado é igual ao atual.');
    const saved = await this.prisma.breathTest.update({
      where: { id },
      data: {
        resultMgL: dto.resultMgL,
        status: breathStatus(dto.resultMgL, test.limitMgL),
        // O primeiro valor digitado pelo motorista nunca se perde, mesmo com várias correções.
        originalResult: test.originalResult ?? test.resultMgL,
        editedByName: userName,
        editedAt: new Date(),
        editNote: dto.note,
      },
      include: TEST_INCLUDE,
    });
    return this.view(saved);
  }

  // ── Aparelhos ─────────────────────────────────────────────────────────────

  async devices() {
    const rows = await this.prisma.breathDevice.findMany({ orderBy: [{ isActive: 'desc' }, { brand: 'asc' }, { serialNumber: 'asc' }] });
    return rows.map((d) => ({ id: d.id, brand: d.brand, model: d.model, serialNumber: d.serialNumber, label: deviceLabel(d), calibrationExpiresAt: dayOf(d.calibrationExpiresAt), isActive: d.isActive }));
  }

  async saveDevice(dto: BreathDeviceDto, id?: string) {
    const tenantId = this.tenantId();
    if (id && !(await this.prisma.breathDevice.findFirst({ where: { id }, select: { id: true } }))) throw new NotFoundException('Aparelho não encontrado.');
    const same = await this.prisma.breathDevice.findFirst({ where: { serialNumber: dto.serialNumber, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
    if (same) throw new ConflictException('Já existe um aparelho com este número de série.');
    const data = {
      brand: dto.brand,
      model: dto.model || null,
      serialNumber: dto.serialNumber,
      calibrationExpiresAt: dto.calibrationExpiresAt ? new Date(`${dto.calibrationExpiresAt}T00:00:00Z`) : null,
      ...(dto.isActive != null ? { isActive: dto.isActive } : {}),
    };
    return id ? this.prisma.breathDevice.update({ where: { id }, data }) : this.prisma.breathDevice.create({ data: { ...data, tenantId } });
  }
}
