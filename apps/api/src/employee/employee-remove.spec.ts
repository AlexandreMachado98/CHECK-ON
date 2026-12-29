import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { EmployeeService } from './employee.service';

function build({ inspections = 0, trips = 0, role = 'MOTORISTA' as string | null } = {}) {
  const tx = {
    user: {
      findFirst: vi.fn().mockResolvedValue(role ? { id: 'u1', role: { name: role } } : null),
      delete: vi.fn(),
      update: vi.fn(),
    },
    employee: { delete: vi.fn(async () => ({ id: 'e1' })) },
  };
  const prisma = {
    employee: { findUnique: vi.fn().mockResolvedValue({ id: 'e1', name: 'Ana', photoUrl: 'foto.jpg' }) },
    checklist: { count: vi.fn().mockResolvedValue(inspections) },
    routeLeg: { count: vi.fn().mockResolvedValue(trips) },
    fuelRecord: { count: vi.fn().mockResolvedValue(0) },
    breathTest: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const storage = { deleteFile: vi.fn().mockResolvedValue(undefined) };
  return { service: new EmployeeService(prisma as never, storage as never), tx, storage };
}

describe('Excluir colaborador', () => {
  it('com inspeção ou viagem no histórico, recusa e explica', async () => {
    const { service, tx } = build({ inspections: 3, trips: 1 });
    await expect(service.remove('e1')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove('e1')).rejects.toThrow('Ana tem 3 inspeções e 1 destino de rota no histórico');
    expect(tx.employee.delete).not.toHaveBeenCalled();
  });

  it('sem histórico, exclui o colaborador, o acesso ao app e a foto do crachá', async () => {
    const { service, tx, storage } = build();
    await service.remove('e1');
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    expect(tx.employee.delete).toHaveBeenCalledWith({ where: { id: 'e1' } });
    expect(storage.deleteFile).toHaveBeenCalledWith('foto.jpg');
  });

  it('usuário do painel ligado ao cadastro continua, só sem o vínculo', async () => {
    const { service, tx } = build({ role: 'GESTOR' });
    await service.remove('e1');
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { employeeId: null } });
  });
});

describe('Fotos de perfil (trocadas por emoji)', () => {
  it('apaga as fotos guardadas e limpa o campo', async () => {
    const prisma = {
      employee: {
        findMany: vi.fn().mockResolvedValue([{ id: 'e1', photoUrl: 'a.jpg' }, { id: 'e2', photoUrl: 'b.jpg' }]),
        updateMany: vi.fn(),
      },
    };
    const storage = { deleteFile: vi.fn().mockRejectedValueOnce(new Error('sumiu')).mockResolvedValue(undefined) };
    const service = new EmployeeService(prisma as never, storage as never);
    await expect(service.purgeProfilePhotos()).resolves.toBe(2);
    expect(storage.deleteFile).toHaveBeenCalledWith('b.jpg');
    expect(prisma.employee.updateMany).toHaveBeenCalledWith({ where: { id: 'e1' }, data: { photoUrl: null } });
    expect(prisma.employee.updateMany).toHaveBeenCalledTimes(2);
  });
});
