import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { UserService } from './user.service';

vi.mock('bcrypt', () => ({ hash: vi.fn().mockResolvedValue('hash') }));

function build(employee: { id: string; name: string; matricula: string | null } | null) {
  const prisma = {
    role: { findFirst: vi.fn().mockResolvedValue({ name: 'MOTORISTA' }) },
    employee: { findFirst: vi.fn().mockResolvedValue(employee) },
    user: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: 'u1', role: { name: 'MOTORISTA' } }) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  return { service: new UserService(prisma as never, {} as never), prisma };
}

describe('Novo usuário sem e-mail', () => {
  const requester = { id: 'g1', role: 'GESTOR' };
  it('com colaborador com matrícula: cria sem e-mail (entra com código da empresa + matrícula)', async () => {
    const { service, prisma } = build({ id: 'e1', name: 'Ana', matricula: 'M-1' });
    await service.create({ name: 'Ana', password: '12345678', roleId: 'r1', employeeId: 'e1' }, requester as never);
    expect(prisma.user.create.mock.calls[0][0].data.email).toBeNull();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('sem e-mail e sem colaborador com matrícula: recusa com explicação', async () => {
    await expect(build(null).service.create({ name: 'X', password: '12345678', roleId: 'r1' }, requester as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(build({ id: 'e1', name: 'Ana', matricula: null }).service.create({ name: 'Ana', password: '12345678', roleId: 'r1', employeeId: 'e1' }, requester as never)).rejects.toThrow('matrícula');
  });
});
