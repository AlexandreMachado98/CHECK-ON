import { describe, expect, it, vi } from 'vitest';
import { historyDays, ManagerReportsService, priceLooksWrong } from './manager-reports';

describe('Relatórios do gestor no app', () => {
  it('preço por litro fora de R$ 2 a R$ 15 é marcado para conferir', () => {
    expect(priceLooksWrong(6.2)).toBe(false);
    expect(priceLooksWrong(1.2)).toBe(true);
    expect(priceLooksWrong(62)).toBe(true);
    expect(priceLooksWrong(null)).toBe(false);
  });

  it('inspeção: itens fora do padrão primeiro, depois conformes e por último os "não se aplica"', async () => {
    const a = (id: string, isCompliant: boolean, notApplicable = false) => ({ id, itemText: id, categoryName: null, itemIsCritical: false, isCompliant, notApplicable, textValue: null, numberValue: null, observations: null, photoUrl: null, photoUrls: [] as string[] });
    const prisma = {
      checklist: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'c1', completedAt: new Date('2026-12-15T10:00:00Z'), templateName: 'Diário', odometerKm: 1000, signedName: 'Ana', syncWarning: null,
          vehicle: { id: 'v1', plate: 'ABC', prefix: null }, driver: { id: 'e1', name: 'Ana' },
          answers: [a('na', true, true), a('ok', true), a('ruim', false)],
        }),
      },
    };
    const out = await new ManagerReportsService(prisma as never, {} as never, {} as never).inspection('c1');
    expect(out.answers.map((x) => x.status)).toEqual(['NAO_CONFORME', 'CONFORME', 'NA']);
    expect(out.problems).toBe(1);
  });

  it('histórico: período só 1, 7 ou 30 dias (o resto vira 7)', () => {
    expect(historyDays('30')).toBe(30);
    expect(historyDays('1')).toBe(1);
    expect(historyDays('365')).toBe(7);
    expect(historyDays(undefined)).toBe(7);
  });

  it('histórico: filtra só com problema e conta os itens não conformes', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: 'c1', completedAt: new Date('2026-12-15T10:00:00Z'), templateName: 'Diário', vehicle: { plate: 'ABC', prefix: '12' }, driver: { name: 'Ana' }, _count: { answers: 2 } },
    ]);
    const out = await new ManagerReportsService({ checklist: { findMany } } as never, {} as never, {} as never).inspections(7, true);
    expect(findMany.mock.calls[0][0].where.answers).toEqual({ some: { isCompliant: false } });
    expect(out[0]).toMatchObject({ id: 'c1', vehicle: 'ABC · 12', driver: 'Ana', problems: 2 });
  });
});
