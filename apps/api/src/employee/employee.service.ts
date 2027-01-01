import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, UnauthorizedException } from '@nestjs/common';
import { cnhNumberValue } from './cnh';
import { randomBytes, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ClsServiceManager } from 'nestjs-cls';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { ImportEmployeesDto } from './dto/import-employees.dto';
import { resolveUnitAssignment, visibleUnitsInclude } from '../unit/unit-assignment';
import { currentUnitIds } from '../common/unit-scope';
import { legendItems } from '../assignment/schedule-utils';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

const dateValue = (value?: string | null): Date | null | undefined =>
  value === undefined ? undefined : value === null || value === '' ? null : new Date(value);
/** Funções aceitas na planilha: a chave ou o nome da tela, sem acento e em qualquer caixa. */
const JOB_TITLES: Record<string, string> = {
  motorista: 'MOTORISTA',
  tecnico: 'TECNICO', 'tecnico de manutencao': 'TECNICO',
  operador: 'OPERADOR', 'operador de frota': 'OPERADOR',
  supervisor: 'SUPERVISOR', 'supervisor operacional': 'SUPERVISOR',
};
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Data da planilha (dd/mm/aaaa, como o Excel em português salva, ou aaaa-mm-dd); null se não for uma data real. */
export function sheetDate(text: string): Date | null {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const [y, m, d] = br ? [+br[3], +br[2], +br[1]] : iso ? [+iso[1], +iso[2], +iso[3]] : [0, 0, 0];
  if (!y) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}
const trainingData = (items: CreateEmployeeDto['trainings'] = []) =>
  items.map((training) => ({
    name: training.name.trim(),
    completedAt: new Date(training.completedAt),
    noExpiry: training.noExpiry === true,
    expiresAt: training.noExpiry ? null : dateValue(training.expiresAt),
  }));

/** Até quantos dias à frente a lista de colaboradores procura o fim de uma ausência. */
const ABSENCE_WINDOW_DAYS = 90;

/**
 * Quem está ausente hoje e até quando: a partir de hoje, os dias seguidos com a mesma sigla. [marks] em ordem de dia,
 * com o dia em AAAA-MM-DD.
 */
export function absencesToday(marks: { driverId: string; day: string; code: string }[], today: string): Map<string, { code: string; until: string }> {
  const byDriver = new Map<string, Map<string, string>>();
  for (const m of marks) {
    const days = byDriver.get(m.driverId) ?? new Map<string, string>();
    days.set(m.day, m.code);
    byDriver.set(m.driverId, days);
  }
  const next = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const out = new Map<string, { code: string; until: string }>();
  for (const [driverId, days] of byDriver) {
    const code = days.get(today);
    if (!code) continue;
    let until = today;
    while (days.get(next(until)) === code) until = next(until);
    out.set(driverId, { code, until });
  }
  return out;
}

@Injectable()
export class EmployeeService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EmployeeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** A foto de perfil saiu do sistema (agora é emoji): apaga as fotos que ainda estiverem guardadas. */
  async onApplicationBootstrap() {
    await this.purgeProfilePhotos().catch((error: Error) => this.logger.warn(`Limpeza das fotos de perfil: ${error.message}`));
  }

  async purgeProfilePhotos() {
    const rows = await this.prisma.employee.findMany({ where: { photoUrl: { not: null } }, select: { id: true, photoUrl: true }, take: 500 });
    for (const row of rows) {
      await this.storage.deleteFile(row.photoUrl as string).catch(() => undefined);
      await this.prisma.employee.updateMany({ where: { id: row.id }, data: { photoUrl: null } });
    }
    if (rows.length) this.logger.log(`${rows.length} foto(s) de perfil apagada(s).`);
    return rows.length;
  }

  async create(createDto: CreateEmployeeDto) {
    await this.assertSupervisor(createDto.supervisorId);
    await this.assertMatriculaAvailable(createDto.matricula);
    const { trainings, unitIds, ...employee } = createDto;
    const units = (await resolveUnitAssignment(this.prisma, unitIds, null)) ?? [];
    const tenantId = ClsServiceManager.getClsService()?.get<string>('tenantId');
    if (!tenantId) throw new UnauthorizedException('Sessão sem empresa associada.');
    return this.prisma.employee.create({
      data: {
        ...employee,
        tenantId,
        name: employee.name.trim(),
        matricula: employee.matricula?.trim() || null,
        admissionDate: dateValue(employee.admissionDate),
        companyIntegrationDate: dateValue(employee.companyIntegrationDate),
        companyIntegrationExpiresAt: dateValue(employee.companyIntegrationExpiresAt),
        clientIntegrationDate: dateValue(employee.clientIntegrationDate),
        clientIntegrationExpiresAt: dateValue(employee.clientIntegrationExpiresAt),
        cnhNumber: cnhNumberValue(employee.cnhNumber),
        cnhCategory: employee.cnhCategory === undefined ? undefined : employee.cnhCategory || null,
        cnhExpiresAt: dateValue(employee.cnhExpiresAt),
        badgeToken: randomBytes(32).toString('hex'),
        trainings: { create: trainingData(trainings) },
        units: { create: units.map((unitId) => ({ unitId })) },
      },
      include: {
        trainings: true,
        supervisor: { select: { id: true, name: true, jobTitle: true } },
        units: visibleUnitsInclude(),
      },
    });
  }

  /**
   * Importação por planilha. Confere todas as linhas antes de gravar; com qualquer problema não grava
   * nada e devolve o motivo de cada linha. Exige o mesmo que o cadastro da tela (nome, matrícula,
   * função e admissão). A matrícula é o login do app, então não pode repetir na empresa inteira
   * (inclusive em contratos que quem importa não vê) nem dentro da planilha.
   */
  async importEmployees(dto: ImportEmployeesDto) {
    const tenantId = ClsServiceManager.getClsService()?.get<string>('tenantId');
    if (!tenantId) throw new UnauthorizedException('Sessão sem empresa associada.');
    const units = await this.prisma.unit.findMany({ where: { isActive: true }, select: { id: true, name: true } });
    const unitsByName = new Map<string, string[]>();
    for (const u of units) unitsByName.set(plain(u.name), [...(unitsByName.get(plain(u.name)) ?? []), u.id]);
    const defaultUnits = (await resolveUnitAssignment(this.prisma, undefined, null)) ?? [];

    const matriculas = [...new Set(dto.rows.map((r) => r.matricula?.trim().toLowerCase()).filter((m): m is string => !!m))];
    const taken = new Map<string, string>();
    if (matriculas.length) {
      const found = await this.prisma.$queryRaw<{ matricula: string; name: string }[]>`
        SELECT "matricula", "name" FROM "Employee"
        WHERE "tenantId" = ${tenantId} AND lower("matricula") IN (${Prisma.join(matriculas)})`;
      for (const e of found) taken.set(e.matricula.toLowerCase(), e.name);
    }

    // Funções cadastradas pelo gestor também valem na planilha (pelo nome, sem acento nem caixa).
    const custom = new Map((await this.prisma.jobFunction.findMany({ select: { name: true } })).map((f) => [plain(f.name), f.name]));

    const seen = new Map<string, number>();
    const today = new Date();
    const results = dto.rows.map((row, i) => {
      const line = i + 2; // linha 1 é o cabeçalho da planilha
      const name = (row.name ?? '').trim().replace(/\s+/g, ' ');
      const matricula = row.matricula?.trim() || null;
      const errors: string[] = [];
      if (!name) errors.push('nome em branco');
      if (!matricula) errors.push('matrícula em branco');
      else {
        const key = matricula.toLowerCase();
        if (taken.has(key)) errors.push(`matrícula já pertence a ${taken.get(key)}`);
        else if (seen.has(key)) errors.push(`matrícula repetida na linha ${seen.get(key)}`);
        else seen.set(key, line);
      }
      let jobTitle: string | null = null;
      if (!row.jobTitle?.trim()) errors.push('função em branco');
      else {
        jobTitle = JOB_TITLES[plain(row.jobTitle)] ?? custom.get(plain(row.jobTitle)) ?? (Object.values(JOB_TITLES).includes(row.jobTitle.trim().toUpperCase()) ? row.jobTitle.trim().toUpperCase() : null);
        if (!jobTitle) errors.push(`função "${row.jobTitle.trim()}" não reconhecida (use Motorista, Técnico, Operador, Supervisor ou uma função cadastrada)`);
      }
      let admissionDate: Date | null = null;
      if (!row.admissionDate?.trim()) errors.push('admissão em branco');
      else {
        admissionDate = sheetDate(row.admissionDate.trim());
        if (!admissionDate) errors.push('admissão inválida (use dd/mm/aaaa)');
        else if (admissionDate > today) errors.push('admissão no futuro');
      }
      let unitIds = defaultUnits;
      const unitNames = (row.units ?? '').split(/[,|]/).map((n) => n.trim()).filter(Boolean);
      if (unitNames.length) {
        unitIds = [];
        for (const n of unitNames) {
          const ids = unitsByName.get(plain(n)) ?? [];
          if (ids.length === 0) errors.push(`contrato "${n}" não encontrado`);
          else if (ids.length > 1) errors.push(`há mais de um contrato "${n}" (renomeie um deles)`);
          else if (!unitIds.includes(ids[0])) unitIds.push(ids[0]);
        }
      } else if (currentUnitIds() && defaultUnits.length === 0) {
        errors.push('informe o contrato');
      }
      return {
        line,
        name,
        ok: errors.length === 0,
        error: errors.join('; ') || undefined,
        unitIds,
        data: {
          id: randomUUID(),
          tenantId,
          name,
          matricula,
          jobTitle,
          departmentName: row.department?.trim() || null,
          admissionDate,
          badgeToken: randomBytes(32).toString('hex'),
        },
      };
    });
    const invalid = results.filter((r) => !r.ok).length;
    const summary = results.map(({ line, name, ok, error }) => ({ line, name, ok, error }));
    if (dto.dryRun || invalid > 0 || results.length === 0) return { created: 0, invalid, results: summary };

    const links = results.flatMap((r) => r.unitIds.map((unitId) => ({ employeeId: r.data.id, unitId })));
    const [created] = await this.prisma.$transaction([
      this.prisma.employee.createMany({ data: results.map((r) => r.data) }),
      this.prisma.employeeUnit.createMany({ data: links }),
    ]);
    return { created: created.count, invalid: 0, results: summary };
  }

  async findAll(now = new Date()) {
    const rows = await this.prisma.employee.findMany({
      include: {
        tenant: { select: { name: true } },
        // Situação do acesso (aplicativo / portal) mostrada na tela Colaboradores.
        user: { select: { id: true, email: true, isActive: true, mustChangePassword: true, lockedUntil: true, role: { select: { name: true } } } },
        trainings: { orderBy: { expiresAt: 'asc' } },
        supervisor: { select: { id: true, name: true, jobTitle: true } },
        units: visibleUnitsInclude(),
      },
      orderBy: { createdAt: 'desc' },
    });
    // Ausente hoje pela escala (férias, atestado...): a sigla, o nome da legenda e até quando vai.
    const today = localDay(now, dashboardTimeZone());
    const from = new Date(`${today}T00:00:00Z`);
    const marks = rows.length
      ? await this.prisma.scheduleMark.findMany({
          where: { day: { gte: from, lte: new Date(from.getTime() + ABSENCE_WINDOW_DAYS * 86_400_000) }, driverId: { in: rows.map((r) => r.id) } },
          orderBy: { day: 'asc' },
          select: { tenantId: true, driverId: true, day: true, code: true },
        })
      : [];
    const legend = marks.length ? legendItems((await this.prisma.tenant.findFirst({ where: { id: marks[0].tenantId }, select: { scheduleLegend: true } }))?.scheduleLegend) : [];
    const away = absencesToday(marks.map((m) => ({ driverId: m.driverId, day: m.day.toISOString().slice(0, 10), code: m.code })), today);
    return rows.map((r) => {
      const a = away.get(r.id);
      return { ...r, absenceToday: a ? { ...a, label: legend.find((i) => i.code === a.code)?.label ?? null } : null };
    });
  }

  async findOne(id: string) {
    const record = await this.prisma.employee.findUnique({
      where: { id },
      include: {
        trainings: { orderBy: { expiresAt: 'asc' } },
        supervisor: { select: { id: true, name: true, jobTitle: true } },
        units: visibleUnitsInclude(),
      },
    });
    if (!record) throw new NotFoundException('Colaborador não encontrado.');
    return record;
  }

  async update(id: string, updateDto: UpdateEmployeeDto) {
    await this.findOne(id);
    await this.assertSupervisor(updateDto.supervisorId, id);
    if (updateDto.matricula !== undefined) await this.assertMatriculaAvailable(updateDto.matricula, id);
    const { trainings, unitIds, ...employee } = updateDto;
    const units = await resolveUnitAssignment(this.prisma, unitIds, await this.currentUnitIds(id));
    return this.prisma.employee.update({
      where: { id },
      data: {
        ...employee,
        name: employee.name?.trim(),
        matricula: employee.matricula === undefined ? undefined : employee.matricula.trim() || null,
        admissionDate: dateValue(employee.admissionDate),
        companyIntegrationDate: dateValue(employee.companyIntegrationDate),
        companyIntegrationExpiresAt: dateValue(employee.companyIntegrationExpiresAt),
        clientIntegrationDate: dateValue(employee.clientIntegrationDate),
        clientIntegrationExpiresAt: dateValue(employee.clientIntegrationExpiresAt),
        cnhNumber: cnhNumberValue(employee.cnhNumber),
        cnhCategory: employee.cnhCategory === undefined ? undefined : employee.cnhCategory || null,
        cnhExpiresAt: dateValue(employee.cnhExpiresAt),
        trainings: trainings === undefined
          ? undefined
          : { deleteMany: {}, create: trainingData(trainings) },
        units: units === undefined ? undefined : { deleteMany: {}, create: units.map((unitId) => ({ unitId })) },
      },
      include: {
        trainings: { orderBy: { expiresAt: 'asc' } },
        supervisor: { select: { id: true, name: true, jobTitle: true } },
        units: visibleUnitsInclude(),
      },
    });
  }

  /** Todos os contratos do funcionário, inclusive as que quem edita não vê (para preservá-las). */
  private async currentUnitIds(employeeId: string): Promise<string[]> {
    const rows = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { units: { select: { unitId: true } } } });
    return rows?.units.map((row) => row.unitId) ?? [];
  }

  async rotateBadgeToken(id: string) {
    await this.findOne(id);
    return this.prisma.employee.update({
      where: { id },
      data: { badgeToken: randomBytes(32).toString('hex') },
      select: { id: true, badgeToken: true },
    });
  }

  async findPublicBadge(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const employee = await this.prisma.employee.findUnique({
      where: { badgeToken: token },
      include: {
        tenant: { select: { name: true } },
        supervisor: { select: { name: true, jobTitle: true } },
        trainings: { orderBy: [{ expiresAt: 'asc' }, { name: 'asc' }] },
      },
    });
    if (!employee?.isActive) return null;

    return {
      name: employee.name,
      avatar: employee.avatar,
      jobTitle: employee.jobTitle,
      departmentName: employee.departmentName,
      admissionDate: employee.admissionDate,
      supervisor: employee.supervisor,
      companyName: employee.tenant.name,
      companyIntegrationDate: employee.companyIntegrationDate,
      companyIntegrationExpiresAt: employee.companyIntegrationExpiresAt,
      clientIntegrationDate: employee.clientIntegrationDate,
      clientIntegrationExpiresAt: employee.clientIntegrationExpiresAt,
      trainings: employee.trainings.map(({ name, completedAt, expiresAt, noExpiry }) => ({ name, completedAt, expiresAt, noExpiry })),
      verifiedAt: new Date().toISOString(),
    };
  }

  /**
   * Exclui o colaborador, o acesso dele ao aplicativo (se tiver) e a foto do crachá. Quem já fez inspeção
   * ou viagem não pode ser excluído: o histórico precisa do motorista. Nesse caso, inative, ou exclua
   * antes as inspeções e viagens de teste.
   */
  async remove(id: string) {
    const employee = await this.findOne(id);
    const [inspections, trips, fuel, breath] = await Promise.all([
      this.prisma.checklist.count({ where: { driverId: id } }),
      this.prisma.routeLeg.count({ where: { driverId: id } }),
      this.prisma.fuelRecord.count({ where: { driverId: id } }),
      this.prisma.breathTest.count({ where: { driverId: id } }),
    ]);
    if (inspections > 0 || trips > 0 || fuel > 0 || breath > 0) {
      const parts = [
        inspections > 0 ? `${inspections} ${inspections === 1 ? 'inspeção' : 'inspeções'}` : '',
        trips > 0 ? `${trips} ${trips === 1 ? 'destino de rota' : 'destinos de rota'}` : '',
        fuel > 0 ? `${fuel} ${fuel === 1 ? 'abastecimento' : 'abastecimentos'}` : '',
        breath > 0 ? `${breath} ${breath === 1 ? 'registro de bafômetro' : 'registros de bafômetro'}` : '',
      ].filter(Boolean);
      throw new ConflictException(
        `${employee.name} tem ${parts.join(' e ')} no histórico. Inative o colaborador para manter o histórico, ou exclua antes essas inspeções e viagens (se forem de teste).`,
      );
    }
    const removed = await this.prisma.$transaction(async (tx) => {
      // Só o acesso de operação (motorista) vai embora; um usuário do painel ligado ao cadastro continua, sem o vínculo.
      const login = await tx.user.findFirst({ where: { employeeId: id }, select: { id: true, role: { select: { name: true } } } });
      if (login) {
        if (['SUPER_ADMIN', 'ADMIN_EMPRESA', 'GESTOR'].includes(login.role.name)) await tx.user.update({ where: { id: login.id }, data: { employeeId: null } });
        else await tx.user.delete({ where: { id: login.id } });
      }
      return tx.employee.delete({ where: { id } });
    });
    // A foto do crachá ia ficar na nuvem sem dono: apaga junto (falha aqui não desfaz a exclusão).
    if (employee.photoUrl) await this.storage.deleteFile(employee.photoUrl).catch(() => undefined);
    return removed;
  }

  /** Matrícula é única por empresa (vazia pode repetir). A extensão do Prisma limita à empresa logada. */
  private async assertMatriculaAvailable(matricula?: string | null, exceptId?: string) {
    const value = matricula?.trim();
    if (!value) return;
    const existing = await this.prisma.employee.findFirst({
      where: { matricula: { equals: value, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { name: true },
    });
    if (existing) throw new ConflictException(`A matrícula ${value} já pertence a ${existing.name}.`);
  }

  private async assertSupervisor(supervisorId?: string | null, employeeId?: string) {
    if (!supervisorId) return;
    if (supervisorId === employeeId) {
      throw new BadRequestException('O colaborador não pode ser seu próprio supervisor.');
    }
    const supervisor = await this.prisma.employee.findFirst({ where: { id: supervisorId, isActive: true } });
    if (!supervisor) {
      throw new BadRequestException('O supervisor precisa ser um colaborador ativo da mesma empresa.');
    }
  }
}
