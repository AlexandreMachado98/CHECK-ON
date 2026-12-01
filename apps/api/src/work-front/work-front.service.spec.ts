import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { WorkFrontService } from './work-front.service';

const unitId = '11111111-1111-4111-8111-111111111111';

function build(opts: { unit?: unknown; current?: unknown; existing?: { id: string; name: string }[] } = {}) {
  const prisma = {
    unit: { findFirst: vi.fn().mockResolvedValue('unit' in opts ? opts.unit : { id: unitId }) },
    workFront: {
      findMany: vi.fn().mockResolvedValue(opts.existing ?? []),
      findFirst: vi.fn().mockResolvedValue('current' in opts ? opts.current : { id: 'w1', unitId }),
      create: vi.fn(({ data }) => Promise.resolve({ id: 'w1', isActive: true, ...data })),
      update: vi.fn(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
  };
  return { service: new WorkFrontService(prisma as never), prisma };
}

describe('Frente de trabalho — cadastro', () => {
  it('cria no contrato com o nome limpo', async () => {
    const { service, prisma } = build();
    const res = await service.create({ unitId, name: '  Coleta   Norte ' });
    expect(prisma.workFront.create.mock.calls[0][0].data).toEqual({ unitId, name: 'Coleta Norte' });
    expect(res).toMatchObject({ name: 'Coleta Norte' });
  });

  it('contrato inexistente, inativo ou de outro gestor: 404 sem criar', async () => {
    const { service, prisma } = build({ unit: null });
    await expect(service.create({ unitId, name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.workFront.create).not.toHaveBeenCalled();
    // A consulta pede contrato ativo.
    expect(prisma.unit.findFirst.mock.calls[0][0].where).toEqual({ id: unitId, isActive: true });
  });

  it('nome em branco é recusado', async () => {
    await expect(build().service.create({ unitId, name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('nome repetido no mesmo contrato (sem acento nem caixa): 409', async () => {
    const { service, prisma } = build({ existing: [{ id: 'a', name: 'Pátio Sul' }] });
    await expect(service.create({ unitId, name: 'patio sul' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.workFront.create).not.toHaveBeenCalled();
    // Só compara com as frentes do mesmo contrato.
    expect(prisma.workFront.findMany.mock.calls[0][0].where).toEqual({ unitId });
  });

  it('corrida no índice único (P2002) também vira 409', async () => {
    const { service, prisma } = build();
    prisma.workFront.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.create({ unitId, name: 'Nova' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('renomeia (a própria frente não conta como repetida) e desativa', async () => {
    const { service, prisma } = build({ existing: [{ id: 'w1', name: 'Coleta Norte' }, { id: 'w2', name: 'Porto' }] });
    await service.update('w1', { name: 'COLETA NORTE ' });
    expect(prisma.workFront.update.mock.calls[0][0]).toMatchObject({ where: { id: 'w1' }, data: { name: 'COLETA NORTE', isActive: undefined } });
    await expect(service.update('w1', { name: 'porto' })).rejects.toBeInstanceOf(ConflictException);
    await service.update('w1', { isActive: false });
    expect(prisma.workFront.update.mock.calls[1][0].data).toEqual({ name: undefined, isActive: false });
  });

  it('frente inexistente ou de outro contrato: 404', async () => {
    await expect(build({ current: null }).service.update('x', { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lista com o contrato, ativas primeiro', async () => {
    const { service, prisma } = build();
    await service.list();
    expect(prisma.workFront.findMany.mock.calls[0][0]).toMatchObject({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  });
});
