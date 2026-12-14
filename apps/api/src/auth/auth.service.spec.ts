import { Test, TestingModule } from '@nestjs/testing';
import { AuthService, REFRESH_REUSE_WINDOW_MS, hashRefreshToken } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { SessionGuardCache } from './session-guard.cache';
import { JwtService } from '@nestjs/jwt';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

// Módulos ESM não aceitam vi.spyOn nas exportações; o mock precisa ser do módulo inteiro.
vi.mock('bcrypt', () => ({ compare: vi.fn() }));
const compareMock = bcrypt.compare as unknown as ReturnType<typeof vi.fn>;

const activeUser = {
  id: 'u1',
  name: 'Carlos',
  email: 'x@x.com',
  isActive: true,
  tenantId: 't1',
  employeeId: 'emp-1',
  passwordHash: 'hash',
  failedLoginCount: 0,
  lockedUntil: null as Date | null,
  mustChangePassword: false,
  tenant: { isActive: true, name: 'Empresa A', code: 'EMPA' },
  role: { name: 'MOTORISTA', permissions: ['vehicle:read'] },
};

function storedToken(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rt-1',
    userId: 'u1',
    familyId: 'fam-1',
    tokenHash: hashRefreshToken('old-token'),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    revokedAt: null as Date | null,
    user: activeUser,
    ...overrides,
  };
}

describe('AuthService', () => {
  let authService: AuthService;

  const mockPrisma = {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    tenant: { findFirst: vi.fn() },
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  };

  const mockJwt = {
    signAsync: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: JwtService, useValue: mockJwt },
        { provide: SessionGuardCache, useValue: { invalidateUser: vi.fn(), invalidateTenant: vi.fn() } },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    mockJwt.signAsync.mockResolvedValue('jwt_token');
    mockPrisma.refreshToken.create.mockResolvedValue({});
    mockPrisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('login do aplicativo (empresa + matrícula, sem senha)', () => {
    it('acesso criado: entra e o token é marcado como "app"', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, employee: { isActive: true } }]);
      const result = await authService.appLogin({ companyCode: 'VISTECSSQV', matricula: 'm-1' });
      expect(result.access_token).toBe('jwt_token');
      expect(mockJwt.signAsync.mock.calls.at(-1)[0]).toMatchObject({ channel: 'app', sub: 'u1' });
      expect(mockPrisma.refreshToken.create.mock.calls.at(-1)[0].data.channel).toBe('app');
      expect(result.user.mustChangePassword).toBe(false);
    });
    it('sem acesso criado: recusa', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([]);
      await expect(authService.appLogin({ companyCode: 'VISTECSSQV', matricula: 'x' }, '7.7.7.7')).rejects.toThrow('acesso foi criado');
    });
    it('colaborador inativo ou acesso bloqueado: recusa', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      for (const user of [{ ...activeUser, isActive: false, employee: { isActive: true } }, { ...activeUser, employee: { isActive: false } }]) {
        mockPrisma.user.findMany.mockResolvedValue([user]);
        await expect(authService.appLogin({ companyCode: 'VISTECSSQV', matricula: 'm-1' })).rejects.toThrow('bloqueado');
      }
    });
    it('perfil de gestão sem senha: pede a senha do portal', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, role: { name: 'TST', permissions: [] }, employee: { isActive: true } }]);
      await expect(authService.appLogin({ companyCode: 'EMPA', matricula: 'm-1' })).rejects.toThrow('senha do portal');
    });
    it('perfil de gestão com a senha errada: recusa e conta a tentativa', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, role: { name: 'SUPERVISOR', permissions: [] }, employee: { isActive: true } }]);
      compareMock.mockResolvedValue(false);
      await expect(authService.appLogin({ companyCode: 'EMPA', matricula: 'm-1', password: 'x' })).rejects.toThrow('Senha incorreta');
      expect(mockPrisma.user.update).toHaveBeenCalled();
    });
    it('perfil de gestão com a senha certa: sessão "app-pw"', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, role: { name: 'GESTOR', permissions: [] }, employee: { isActive: true } }]);
      compareMock.mockResolvedValue(true);
      await authService.appLogin({ companyCode: 'EMPA', matricula: 'm-1', password: 'certa' });
      expect(mockJwt.signAsync.mock.calls.at(-1)[0]).toMatchObject({ channel: 'app-pw' });
    });
    it('perfil de gestão com senha provisória: entra no app e o app pede a senha definitiva', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, mustChangePassword: true, role: { name: 'TST', permissions: [] }, employee: { isActive: true } }]);
      compareMock.mockResolvedValue(true);
      const result = await authService.appLogin({ companyCode: 'EMPA', matricula: 'm-1', password: 'provisoria' });
      expect(mockJwt.signAsync.mock.calls.at(-1)[0]).toMatchObject({ channel: 'app-pw' });
      expect(result.user.mustChangePassword).toBe(true);
    });
    it('sessão antiga do app (sem senha) de um gestor não renova: entra de novo com a senha', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue({ ...storedToken({ user: { ...activeUser, role: { name: 'GESTOR', permissions: [] } } }), channel: 'app' });
      await expect(authService.refresh('old-token')).rejects.toThrow('senha do portal');
    });
    it('renovação de uma sessão do app continua sendo só do app', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue({ ...storedToken(), channel: 'app' });
      await authService.refresh('old-token');
      expect(mockJwt.signAsync.mock.calls.at(-1)[0]).toMatchObject({ channel: 'app' });
    });
  });

  describe('login', () => {
    it('deve rejeitar login se o usuário não for encontrado', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);

      await expect(authService.login({ email: 'x@x.com', password: '123' }))
        .rejects.toThrow(new UnauthorizedException('Login ou senha incorretos.'));
    });

    it('procura o e-mail sem diferenciar maiúsculas', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await authService.login({ email: ' X@X.com ', password: '123' }).catch(() => undefined);
      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: { equals: 'X@X.com', mode: 'insensitive' } } }),
      );
    });

    it('entra com código da empresa + matrícula', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([activeUser]);
      compareMock.mockResolvedValue(true);

      const result = await authService.login({ companyCode: 'EMPA', matricula: 'M-1', password: 'x' });
      expect(result.access_token).toBe('jwt_token');
      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 't1', employee: { matricula: { equals: 'M-1', mode: 'insensitive' } } } }),
      );
      expect(result.user).toMatchObject({ tenantCode: 'EMPA', mustChangePassword: false });
    });

    it('código de empresa inexistente responde igual a senha errada', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue(null);
      await expect(authService.login({ companyCode: 'XX', matricula: '1', password: 'x' }))
        .rejects.toThrow(new UnauthorizedException('Login ou senha incorretos.'));
    });

    it('na 5ª senha errada seguida bloqueia o login por 15 minutos', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, failedLoginCount: 4 });
      compareMock.mockResolvedValue(false);
      await expect(authService.login({ email: 'x@x.com', password: 'errada' })).rejects.toThrow(UnauthorizedException);
      const data = mockPrisma.user.update.mock.calls.at(-1)[0].data;
      expect(data.failedLoginCount).toBe(0);
      expect(data.lockedUntil.getTime()).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    });

    it('com o login bloqueado, nem confere a senha', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, lockedUntil: new Date(Date.now() + 5 * 60 * 1000) });
      compareMock.mockClear();
      await expect(authService.login({ email: 'x@x.com', password: 'certa' })).rejects.toThrow(/Muitas tentativas/);
      expect(compareMock).not.toHaveBeenCalled();
    });

    it('com senha errada não revela se a conta está bloqueada', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, isActive: false });
      compareMock.mockResolvedValue(false);

      await expect(authService.login({ email: 'x@x.com', password: 'errada' }))
        .rejects.toThrow(new UnauthorizedException('Login ou senha incorretos.'));
    });

    it('com a senha certa, avisa que o acesso está bloqueado', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, isActive: false });
      compareMock.mockResolvedValue(true);

      await expect(authService.login({ email: 'x@x.com', password: '123' }))
        .rejects.toThrow(new UnauthorizedException('Seu acesso está bloqueado. Procure o administrador da sua empresa.'));
    });

    it('com a senha certa, avisa que a empresa está desativada', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, tenant: { isActive: false, name: 'X' } });
      compareMock.mockResolvedValue(true);

      await expect(authService.login({ email: 'x@x.com', password: '123' }))
        .rejects.toThrow(new UnauthorizedException('A empresa desta conta está desativada. Procure o suporte do CHECK-ON.'));
    });

    it('deve rejeitar login se a senha estiver incorreta', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(activeUser);
      compareMock.mockResolvedValue(false);

      await expect(authService.login({ email: 'x@x.com', password: 'wrong' }))
        .rejects.toThrow(new UnauthorizedException('Login ou senha incorretos.'));
      expect(mockPrisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('deve retornar tokens e dados do usuário se o login for válido', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(activeUser);
      compareMock.mockResolvedValue(true);

      const result = await authService.login({ email: 'x@x.com', password: 'correct' });

      expect(result.access_token).toBe('jwt_token');
      expect(result.refresh_token).toEqual(expect.any(String));
      expect(result.refresh_token.length).toBeGreaterThanOrEqual(64);
      expect(result.user).toMatchObject({ id: 'u1', tenantId: 't1', employeeId: 'emp-1', role: 'MOTORISTA' });

      // Só o hash vai para o banco, nunca o token em si.
      const saved = mockPrisma.refreshToken.create.mock.calls[0][0].data;
      expect(saved.tokenHash).toBe(hashRefreshToken(result.refresh_token));
      expect(saved.tokenHash).not.toBe(result.refresh_token);
      expect(saved.userId).toBe('u1');
      expect(new Date(result.refresh_token_expires_at).getTime()).toBe(saved.expiresAt.getTime());
    });
  });

  describe('refresh', () => {
    it('troca um token válido por um novo par e revoga o anterior', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(storedToken());

      const result = await authService.refresh('old-token');

      expect(mockPrisma.refreshToken.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashRefreshToken('old-token') } }),
      );
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'rt-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(result.access_token).toBe('jwt_token');
      expect(result.refresh_token).not.toBe('old-token');
      expect(mockPrisma.refreshToken.create.mock.calls[0][0].data.familyId).toBe('fam-1');
    });

    it('recusa token desconhecido', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(null);
      await expect(authService.refresh('nada')).rejects.toThrow(UnauthorizedException);
    });

    it('recusa token expirado', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(storedToken({ expiresAt: new Date(Date.now() - 1000) }));
      await expect(authService.refresh('old-token')).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('aceita reenvio logo após a troca (resposta perdida por falha de rede)', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(storedToken({ revokedAt: new Date(Date.now() - 5000) }));

      const result = await authService.refresh('old-token');

      expect(result.access_token).toBe('jwt_token');
      expect(mockPrisma.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('reuso de token antigo derruba todas as sessões daquele login', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(
        storedToken({ revokedAt: new Date(Date.now() - REFRESH_REUSE_WINDOW_MS - 1000) }),
      );

      await expect(authService.refresh('old-token')).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'fam-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(mockPrisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it('recusa e revoga quando o usuário foi desativado', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(storedToken({ user: { ...activeUser, isActive: false } }));

      await expect(authService.refresh('old-token')).rejects.toThrow('Conta inativa');
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { familyId: 'fam-1', revokedAt: null } }),
      );
      expect(mockPrisma.refreshToken.create).not.toHaveBeenCalled();
    });
  });

  describe('assinatura vencida (DDS Master)', () => {
    const expiredTenant = { isActive: true, name: 'Empresa A', code: 'EMPA', subscriptionEndsAt: new Date(Date.now() - 10 * 86400000), graceDays: 5 };
    const graceTenant = { ...expiredTenant, subscriptionEndsAt: new Date(Date.now() - 2 * 86400000) };

    it('login no portal: recusa depois da carência (só com a senha certa)', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, tenant: expiredTenant });
      compareMock.mockResolvedValue(true);
      await expect(authService.login({ email: 'x@x.com', password: '123' })).rejects.toThrow('assinatura do CHECK-ON da sua empresa venceu');
      compareMock.mockResolvedValue(false);
      await expect(authService.login({ email: 'x@x.com', password: 'errada' })).rejects.toThrow('Login ou senha incorretos.');
    });
    it('na carência ainda entra', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ ...activeUser, tenant: graceTenant });
      compareMock.mockResolvedValue(true);
      await expect(authService.login({ email: 'x@x.com', password: '123' })).resolves.toMatchObject({ access_token: 'jwt_token' });
    });
    it('login do aplicativo: recusa depois da carência', async () => {
      mockPrisma.tenant.findFirst.mockResolvedValue({ id: 't1' });
      mockPrisma.user.findMany.mockResolvedValue([{ ...activeUser, tenant: expiredTenant, employee: { isActive: true } }]);
      await expect(authService.appLogin({ companyCode: 'EMPA', matricula: 'm-1' })).rejects.toThrow('venceu');
    });
    it('renovação de sessão: recusa sem encerrar a sessão (renovou, volta a funcionar)', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(storedToken({ user: { ...activeUser, tenant: expiredTenant } }));
      await expect(authService.refresh('old-token')).rejects.toThrow('venceu');
      expect(mockPrisma.refreshToken.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ where: { familyId: 'fam-1', revokedAt: null } }));
    });
  });

  describe('logout', () => {
    it('revoga o token pelo hash', async () => {
      await authService.logout('old-token');
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { tokenHash: hashRefreshToken('old-token'), revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('me', () => {
    it('devolve o usuário com o funcionário vinculado', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        employee: { id: 'emp-1', name: 'Carlos', matricula: '123', jobTitle: null, photoUrl: null, isActive: true },
      });

      const result = await authService.me('u1');

      expect(result).toMatchObject({ id: 'u1', role: 'MOTORISTA', employee: { id: 'emp-1' } });
      expect(result).not.toHaveProperty('passwordHash');
    });

    it('omite funcionário inativo', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        ...activeUser,
        employee: { id: 'emp-1', name: 'Carlos', matricula: null, jobTitle: null, photoUrl: null, isActive: false },
      });
      expect((await authService.me('u1')).employee).toBeNull();
    });

    it('falha se o usuário não existir mais', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await expect(authService.me('u1')).rejects.toThrow(NotFoundException);
    });
  });
});
