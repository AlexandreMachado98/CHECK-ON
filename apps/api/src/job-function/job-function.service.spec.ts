import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';
import { JobFunctionService } from './job-function.service';
import { functionNameTaken } from './job-function-rules';

function build(existing: { id: string; name: string }[] = [], inUse = 0) {
  vi.spyOn(ClsServiceManager, 'getClsService').mockReturnValue({ get: () => 't1' } as never);
  const tx = { employee: { updateMany: vi.fn() }, jobFunction: { update: vi.fn(async ({ data }) => ({ id: 'f1', name: data.name })) } };
  const prisma = {
    jobFunction: {
      findMany: vi.fn().mockResolvedValue(existing),
      findFirst: vi.fn(async ({ where }) => existing.find((f) => f.id === where.id) ?? null),
      create: vi.fn(async ({ data }) => ({ id: 'novo', name: data.name })),
      delete: vi.fn(),
    },
    employee: { count: vi.fn().mockResolvedValue(inUse), groupBy: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { service: new JobFunctionService(prisma as never), prisma, tx };
}

afterEach(() => vi.restoreAllMocks());

describe('Funções cadastradas', () => {
  it('nome repetido (ignorando acento e caixa) ou igual a uma função fixa é recusado', () => {
    expect(functionNameTaken('auxiliar de patio', [{ id: '1', name: 'Auxiliar de Pátio' }])).toBe(true);
    expect(functionNameTaken('Motorista', [])).toBe(true);
    expect(functionNameTaken('Técnico de manutenção', [])).toBe(true);
    expect(functionNameTaken('Soldador', [{ id: '1', name: 'Auxiliar' }])).toBe(false);
    expect(functionNameTaken('Auxiliar', [{ id: '1', name: 'Auxiliar' }], '1')).toBe(false);
  });

  it('cadastra com o nome limpo e recusa nome repetido', async () => {
    const { service, prisma } = build([{ id: 'f1', name: 'Soldador' }]);
    await expect(service.create({ name: '  Auxiliar   de  Pátio ' })).resolves.toMatchObject({ name: 'Auxiliar de Pátio' });
    expect(prisma.jobFunction.create).toHaveBeenCalled();
    await expect(service.create({ name: 'soldador' })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.create({ name: '   ' })).rejects.toThrow('Informe o nome da função.');
  });

  it('renomear atualiza os colaboradores que usam a função', async () => {
    const { service, tx } = build([{ id: 'f1', name: 'Soldador' }]);
    await expect(service.rename('f1', { name: 'Soldador Sênior' })).resolves.toMatchObject({ name: 'Soldador Sênior' });
    expect(tx.employee.updateMany).toHaveBeenCalledWith({ where: { jobTitle: 'Soldador' }, data: { jobTitle: 'Soldador Sênior' } });
  });

  it('só exclui função sem colaborador', async () => {
    const used = build([{ id: 'f1', name: 'Soldador' }], 2);
    await expect(used.service.remove('f1')).rejects.toThrow('2 colaboradores usam a função "Soldador"');
    expect(used.prisma.jobFunction.delete).not.toHaveBeenCalled();
    const free = build([{ id: 'f1', name: 'Soldador' }], 0);
    await expect(free.service.remove('f1')).resolves.toEqual({ ok: true });
    await expect(free.service.remove('inexistente')).rejects.toBeInstanceOf(NotFoundException);
  });
});
