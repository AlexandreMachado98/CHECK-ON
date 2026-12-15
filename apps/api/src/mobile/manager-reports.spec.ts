import { describe, expect, it, vi } from 'vitest';
import { ManagerReportsService, priceLooksWrong } from './manager-reports';

describe('Relatórios do gestor no app', () => {
  it('preço por litro fora de R$ 2 a R$ 15 é marcado para conferir', () => {
    expect(priceLooksWrong(6.2)).toBe(false);
    expect(priceLooksWrong(1.2)).toBe(true);
    expect(priceLooksWrong(62)).toBe(true);
    expect(priceLooksWrong(null)).toBe(false);
  });

  it('inspeção: itens fora do padrão primeiro, depois conformes e por último os "não se aplica"', async () => {
    const a = (id: string, isCompliant: boolean, notApplicable = false) => ({ id, itemText: id, categoryName: null, itemIsCritical: false, isCompliant, notApplicable, textValue: null, numberValue: null, observations: null, photoUrl: null });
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
});
