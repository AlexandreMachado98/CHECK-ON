import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { GESTOR, MOTORISTA, ROLE_LABELS, SUPERVISOR, TST, assignableRoleNames } from '../role/role-definitions';
import { resolveUnitAssignment, visibleUnitsInclude } from '../unit/unit-assignment';
import { SessionGuardCache } from '../auth/session-guard.cache';
import { generateTemporaryPassword } from '../auth/password';
import { CreateAccessDto } from './dto/create-access.dto';

/** Quem faz a alteração (vem do token). */
export type Requester = { id: string; role: string };

/** Perfis cujo acesso depende dos contratos vinculados ao login. */
const UNIT_SCOPED_PANEL_ROLES = [GESTOR, SUPERVISOR, TST];

const USER_SELECT_BASE = {
  id: true,
  name: true,
  email: true,
  isActive: true,
  roleId: true,
  role: { select: { id: true, name: true } },
  employeeId: true,
  employee: { select: { id: true, name: true, matricula: true } },
  mustChangePassword: true,
  lockedUntil: true,
} as const;

/** Campos do login, com os contratos que quem pede pode ver. */
function userSelect() {
  return { ...USER_SELECT_BASE, units: visibleUnitsInclude() };
}

type UserRow = { role: { id: string; name: string } } & Record<string, unknown>;

function withRoleLabel<T extends UserRow>(user: T) {
  return { ...user, role: { ...user.role, label: ROLE_LABELS[user.role.name] ?? user.role.name } };
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessionCache: SessionGuardCache,
  ) {}

  async create(dto: CreateUserDto, requester: Requester) {
    const roleName = await this.assertAssignableRole(dto.roleId, requester);
    const units = await this.unitsForNewLogin(roleName, dto.unitIds);

    // O e-mail é opcional; quando vem, é único em toda a plataforma, não só na empresa.
    if (dto.email) {
      const existing = await this.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE lower(email) = lower(${dto.email}) LIMIT 1`;
      if (existing.length > 0) throw new ConflictException('Este e-mail já está em uso.');
    }

    const employee = dto.employeeId ? await this.assertEmployeeAvailable(dto.employeeId) : null;
    // Sem e-mail, o login é código da empresa + matrícula: precisa de um colaborador com matrícula.
    if (!dto.email && !employee?.matricula) {
      throw new BadRequestException('Informe o e-mail ou vincule um colaborador com matrícula (ele entra com o código da empresa + a matrícula).');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      // O tenantId é preenchido pela extensão do Prisma com a empresa de quem está logado.
      // A senha definida por outra pessoa é provisória: troca obrigatória no primeiro login.
      data: {
        name: dto.name.trim(),
        email: dto.email ?? null,
        passwordHash,
        roleId: dto.roleId,
        employeeId: dto.employeeId || null,
        mustChangePassword: true,
        units: { create: units.map((unitId) => ({ unitId })) },
      } as never,
      select: userSelect(),
    });
    return withRoleLabel(user);
  }

  async findAll() {
    const users = await this.prisma.user.findMany({ select: userSelect(), orderBy: { createdAt: 'desc' } });
    return users.map(withRoleLabel);
  }

  async update(id: string, dto: UpdateUserDto, requester: Requester) {
    const target = await this.prisma.user.findFirst({ where: { id }, select: { id: true, role: { select: { name: true } } } });
    if (!target) throw new NotFoundException('Usuário não encontrado.');

    // Gestor não altera administradores da empresa (nem SUPER_ADMIN, que nem aparece aqui).
    if (!assignableRoleNames(requester.role).includes(target.role.name)) {
      throw new ForbiddenException('Seu perfil não pode alterar este usuário.');
    }
    if (id === requester.id) {
      if (dto.isActive === false) throw new BadRequestException('Você não pode bloquear o seu próprio acesso.');
      if (dto.roleId) throw new BadRequestException('Você não pode alterar o seu próprio perfil.');
    }
    const newRoleName = dto.roleId ? await this.assertAssignableRole(dto.roleId, requester) : null;
    if (dto.employeeId) await this.assertEmployeeAvailable(dto.employeeId, id);
    const units = await this.unitsForUpdatedLogin(id, newRoleName ?? target.role.name, newRoleName !== null && newRoleName !== target.role.name, dto.unitIds);

    const data: {
      name?: string; roleId?: string; isActive?: boolean; passwordHash?: string; employeeId?: string | null;
      mustChangePassword?: boolean; passwordChangedAt?: Date; failedLoginCount?: number; lockedUntil?: Date | null;
      units?: { deleteMany: Record<string, never>; create: { unitId: string }[] };
    } = {};
    if (units !== undefined) data.units = { deleteMany: {}, create: units.map((unitId) => ({ unitId })) };
    if (dto.employeeId !== undefined) data.employeeId = dto.employeeId || null;
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.roleId !== undefined) data.roleId = dto.roleId;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.password) {
      // Senha definida pelo administrador: provisória, e os logins abertos com a senha antiga caem.
      Object.assign(data, await this.temporaryPasswordData(dto.password));
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id }, data, select: userSelect() });
      // Bloqueio ou troca de senha encerram as sessões abertas (inclusive no app).
      if (data.isActive === false || data.passwordHash) {
        await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return user;
    });
    this.sessionCache.invalidateUser(id);
    return withRoleLabel(updated);
  }

  /**
   * "Criar acesso" a partir de um colaborador: login por código da empresa + matrícula (e e-mail, se informado),
   * com senha provisória mostrada uma única vez para a empresa entregar à pessoa.
   */
  async createAccess(dto: CreateAccessDto, requester: Requester) {
    const roleName = await this.assertAssignableRole(dto.roleId, requester);
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId },
      select: { id: true, name: true, matricula: true, isActive: true, tenant: { select: { code: true } }, units: visibleUnitsInclude() },
    });
    // Sem contratos escolhidos, o gestor/supervisor fica com os contratos do colaborador (as que quem cria vê).
    const employeeUnits = employee?.units.map((link) => link.unit.id) ?? [];
    const units = await this.unitsForNewLogin(roleName, dto.unitIds ?? (employeeUnits.length ? employeeUnits : undefined));
    if (!employee) throw new BadRequestException('Colaborador não encontrado.');
    if (!employee.isActive) throw new BadRequestException('Reative o colaborador antes de criar o acesso.');
    if (!employee.matricula?.trim()) {
      throw new BadRequestException('Cadastre a matrícula do colaborador: ela é o login dele no aplicativo e no portal.');
    }
    await this.assertEmployeeAvailable(employee.id);
    if (dto.email) {
      const taken = await this.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE lower(email) = ${dto.email} LIMIT 1`;
      if (taken.length > 0) throw new ConflictException('Este e-mail já está em uso.');
    }

    // Motorista usa só o aplicativo, que entra com código da empresa + matrícula (sem senha).
    // Os demais perfis também entram no portal: recebem senha provisória.
    const role = await this.prisma.role.findFirst({ where: { id: dto.roleId }, select: { name: true } });
    const appOnly = role?.name === MOTORISTA;
    const temporaryPassword = appOnly ? null : generateTemporaryPassword();
    const user = await this.prisma.user.create({
      data: {
        name: employee.name,
        email: dto.email ?? null,
        // Sem senha de uso real para o motorista: um valor aleatório que ninguém conhece.
        passwordHash: await bcrypt.hash(temporaryPassword ?? generateTemporaryPassword(32), 10),
        roleId: dto.roleId,
        employeeId: employee.id,
        mustChangePassword: !appOnly,
        units: { create: units.map((unitId) => ({ unitId })) },
      } as never,
      select: userSelect(),
    });
    return {
      user: withRoleLabel(user),
      credentials: { companyCode: employee.tenant.code, matricula: employee.matricula, email: dto.email ?? null, temporaryPassword },
    };
  }

  /** Nova senha provisória gerada pelo sistema (para quem esqueceu a senha). Os logins abertos caem. */
  async resetPassword(id: string, requester: Requester) {
    if (id === requester.id) throw new BadRequestException('Para a sua própria senha, use "Alterar senha".');
    const target = await this.prisma.user.findFirst({
      where: { id },
      select: { id: true, email: true, role: { select: { name: true } }, employee: { select: { matricula: true } }, tenant: { select: { code: true } } },
    });
    if (!target) throw new NotFoundException('Usuário não encontrado.');
    if (!assignableRoleNames(requester.role).includes(target.role.name)) {
      throw new ForbiddenException('Seu perfil não pode alterar este usuário.');
    }
    if (target.role.name === MOTORISTA) {
      throw new BadRequestException('O motorista entra no aplicativo só com o código da empresa e a matrícula: não tem senha para redefinir.');
    }
    const temporaryPassword = generateTemporaryPassword();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: await this.temporaryPasswordData(temporaryPassword) });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    this.sessionCache.invalidateUser(id);
    return {
      credentials: {
        companyCode: target.tenant.code,
        matricula: target.employee?.matricula ?? null,
        email: target.email,
        temporaryPassword,
      },
    };
  }

  private async temporaryPasswordData(password: string) {
    return {
      passwordHash: await bcrypt.hash(password, 10),
      mustChangePassword: true,
      passwordChangedAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    };
  }

  /** O colaborador precisa ser da mesma empresa e não ter outro login vinculado. */
  private async assertEmployeeAvailable(employeeId: string, exceptUserId?: string) {
    // A extensão do Prisma restringe as buscas à empresa de quem está logado.
    const employee = await this.prisma.employee.findFirst({ where: { id: employeeId }, select: { id: true, name: true, matricula: true } });
    if (!employee) throw new BadRequestException('Colaborador não encontrado.');
    const linked = await this.prisma.user.findFirst({
      where: { employeeId, ...(exceptUserId ? { NOT: { id: exceptUserId } } : {}) },
      select: { name: true },
    });
    if (linked) throw new ConflictException(`${employee.name} já está vinculado ao login de ${linked.name}.`);
    return employee;
  }

  /**
   * Contratos de um login novo. Só gestor e supervisor têm contratos no login: o administrador vê
   * todas e o motorista segue os contratos do funcionário dele.
   */
  private async unitsForNewLogin(roleName: string, requested: string[] | undefined): Promise<string[]> {
    if (!UNIT_SCOPED_PANEL_ROLES.includes(roleName)) return [];
    return (await resolveUnitAssignment(this.prisma, requested, null)) ?? [];
  }

  /** Contratos depois de editar um login; undefined quando não mudam. */
  private async unitsForUpdatedLogin(
    userId: string,
    roleName: string,
    roleChanged: boolean,
    requested: string[] | undefined,
  ): Promise<string[] | undefined> {
    if (!UNIT_SCOPED_PANEL_ROLES.includes(roleName)) return roleChanged ? [] : undefined;
    // Virou gestor/supervisor agora: começa como um login novo (padrão de contratos).
    if (roleChanged) return (await resolveUnitAssignment(this.prisma, requested, null)) ?? [];
    const current = await this.prisma.user.findFirst({ where: { id: userId }, select: { units: { select: { unitId: true } } } });
    return resolveUnitAssignment(this.prisma, requested, current?.units.map((row) => row.unitId) ?? []);
  }

  /** O perfil precisa ser da mesma empresa e estar entre os que quem pede pode atribuir. Devolve o nome do perfil. */
  private async assertAssignableRole(roleId: string, requester: Requester): Promise<string> {
    // A extensão do Prisma restringe a busca à empresa de quem está logado.
    const role = await this.prisma.role.findFirst({ where: { id: roleId }, select: { name: true } });
    if (!role) throw new BadRequestException('Perfil inválido.');
    if (!assignableRoleNames(requester.role).includes(role.name)) {
      throw new ForbiddenException('Seu perfil não pode atribuir este perfil de acesso.');
    }
    return role.name;
  }
}
