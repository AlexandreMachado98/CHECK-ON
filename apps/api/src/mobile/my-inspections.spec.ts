import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { MyInspectionsService, answerResult } from './my-inspections';

function build(rows: unknown[] = [], detail: unknown = null, account: unknown = { employeeId: 'e1' }) {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue(account) },
    employee: { findFirst: vi.fn().mockResolvedValue({ id: 'e1' }) },
    checklist: { findMany: vi.fn().mockResolvedValue(rows), findFirst: vi.fn().mockResolvedValue(detail) },
  };
  return { service: new MyInspectionsService(prisma as never), prisma };
}

const row = (id: string, answers: { isCompliant: boolean; notApplicable: boolean; nonConformity: { id: string } | null }[] = []) => ({
  id, completedAt: new Date('2026-12-02T08:00:00Z'), odometerKm: 1000, deviceInfo: 'Android 14 - app 1.4.37',
  vehicle: { plate: 'SMF8E45', prefix: 'SM45' }, template: { name: 'Diário' }, answers,
});

describe('Histórico de inspeções do motorista (app)', () => {
  it('resultado do item: conforme, não conforme ou N/A', () => {
    expect(answerResult({ isCompliant: true, notApplicable: false })).toBe('CONFORME');
    expect(answerResult({ isCompliant: false, notApplicable: false })).toBe('NAO_CONFORME');
    expect(answerResult({ isCompliant: true, notApplicable: true })).toBe('NA');
  });

  it('lista só as do próprio motorista, com os totais, e pagina de 20 em 20', async () => {
    const answers = [
      { isCompliant: true, notApplicable: false, nonConformity: null },
      { isCompliant: false, notApplicable: false, nonConformity: { id: 'nc1' } },
      { isCompliant: true, notApplicable: true, nonConformity: null },
    ];
    const rows = Array.from({ length: 21 }, (_, i) => row(`id-${i}`, i === 0 ? answers : []));
    const { service, prisma } = build(rows);
    const page = await service.list('u1');
    expect(page.items).toHaveLength(20);
    expect(page.items[0]).toEqual({
      id: 'id-0', completedAt: '2026-12-02T08:00:00.000Z', vehicleLabel: 'SMF8E45 · SM45', templateName: 'Diário',
      items: 3, nonCompliant: 1, ncsOpened: 1, odometerKm: 1000, deviceInfo: 'Android 14 - app 1.4.37',
    });
    expect(page.nextCursor).toBe('id-19');
    expect(prisma.checklist.findMany.mock.calls[0][0].where).toEqual({ driverId: 'e1', completedAt: { not: null } });
    await service.list('u1', 'id-19');
    expect(prisma.checklist.findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: 'id-19' }, skip: 1 });
  });

  it('última página: sem próximo cursor', async () => {
    const { service } = build([row('a'), row('b')]);
    expect((await service.list('u1')).nextCursor).toBeNull();
  });

  it('detalhe: itens em ordem de seção e item; inspeção de outro motorista não aparece', async () => {
    const detail = {
      id: 'k1', startedAt: new Date('2026-12-02T07:50:00Z'), completedAt: new Date('2026-12-02T08:00:00Z'), odometerKm: 1000, deviceInfo: null,
      vehicle: { plate: 'SMF8E45', prefix: null }, template: { name: 'Diário' },
      answers: [
        { isCompliant: false, notApplicable: false, textValue: null, numberValue: null, observations: 'careca', itemText: 'Pneus', categoryName: 'Rodagem', item: { text: 'Pneus', order: 1, category: { name: 'Rodagem', order: 2 } }, nonConformity: { status: 'OPEN' } },
        { isCompliant: true, notApplicable: false, textValue: null, numberValue: 7, observations: null, itemText: null, categoryName: null, item: { text: 'Extintor', order: 0, category: { name: 'Segurança', order: 1 } }, nonConformity: null },
      ],
    };
    const { service, prisma } = build([], detail);
    const result = await service.detail('u1', 'k1');
    expect(result.items.map((i) => i.text)).toEqual(['Extintor', 'Pneus']);
    expect(result.items[0]).toEqual({ category: 'Segurança', text: 'Extintor', result: 'CONFORME', value: '7', observations: null, ncStatus: null });
    expect(result.items[1]).toMatchObject({ result: 'NAO_CONFORME', observations: 'careca', ncStatus: 'OPEN' });
    expect(prisma.checklist.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'k1', driverId: 'e1' });
    await expect(build([], null).service.detail('u1', 'k1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('usuário sem colaborador vinculado: 400', async () => {
    await expect(build([], null, { employeeId: null }).service.list('u1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
