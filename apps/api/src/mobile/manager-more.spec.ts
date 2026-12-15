import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ManagerMoreService } from './manager-more';

describe('Fechar rota esquecida pelo app', () => {
  const build = (leg: unknown) => {
    const prisma = { routeLeg: { findFirst: vi.fn().mockResolvedValue(leg) } };
    const routes = { managerEdit: vi.fn().mockResolvedValue({ ok: true }) };
    return { service: new ManagerMoreService(prisma as never, {} as never, {} as never, routes as never), routes };
  };
  it('mantém a saída e grava a chegada com o motivo (mesma correção do portal)', async () => {
    const { service, routes } = build({ id: 'l1', startKm: 1000, startedAt: new Date('2026-12-10T08:00:00Z'), endedAt: null });
    await service.closeLeg('l1', { endKm: 1080, endedAt: '2026-12-10T17:00:00.000Z', note: 'Esqueceu de encerrar' }, 'u');
    expect(routes.managerEdit).toHaveBeenCalledWith('l1', { startKm: 1000, startedAt: '2026-12-10T08:00:00.000Z', endKm: 1080, endedAt: '2026-12-10T17:00:00.000Z', note: 'Esqueceu de encerrar' }, 'u');
  });
  it('rota já encerrada não é fechada de novo', async () => {
    const { service } = build({ id: 'l1', startKm: 1, startedAt: new Date(), endedAt: new Date() });
    await expect(service.closeLeg('l1', { endKm: 2, endedAt: new Date().toISOString(), note: 'teste' }, 'u')).rejects.toBeInstanceOf(BadRequestException);
  });
});
