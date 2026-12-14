import { describe, expect, it, vi } from 'vitest';
import { ManagerActionsService, ncTitle } from './manager-actions';

describe('Tratativas pelo app', () => {
  it('título: item do checklist, senão a avaria relatada', () => {
    expect(ncTitle({ item: { text: 'Pneus' }, answer: { itemText: 'Pneus em bom estado' }, reportCategory: null })).toBe('Pneus em bom estado');
    expect(ncTitle({ item: null, answer: null, reportCategory: 'PNEU' })).toContain('Avaria relatada');
  });

  it('lista ativas com as mais graves primeiro', async () => {
    const row = (id: string, severity: string) => ({ id, severity, status: 'OPEN', createdAt: new Date('2026-12-10T12:00:00Z'), source: 'CHECKLIST', occurrences: 1, reportCategory: null, item: { text: id }, answer: null, vehicle: null });
    const prisma = { nonConformity: { findMany: vi.fn().mockResolvedValue([row('a', 'LOW'), row('b', 'CRITICAL'), row('c', 'HIGH')]) } };
    const out = await new ManagerActionsService(prisma as never).list();
    expect(out.items.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });
});
