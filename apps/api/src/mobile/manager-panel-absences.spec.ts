import { describe, expect, it, vi } from 'vitest';
import { ManagerPanelService } from './manager-panel';

function build(schedule: unknown) {
  const day = {
    day: '2027-02-03',
    updatedAt: '2027-02-03T15:00:00.000Z',
    checklists: { done: 0, expected: 1, yesterday: 0 },
    inRoute: { now: 0, yesterday: 0 },
    notStarted: { count: 1, late: 0, usesSchedule: true },
    fleet: { total: 0, released: 0, attention: 0, blocked: 0, list: [] },
    forgottenRoutes: [],
    submissionIssues: [],
    schedule,
  };
  const prisma = {
    nonConformity: { groupBy: vi.fn().mockResolvedValue([]) },
    extraShift: { count: vi.fn().mockResolvedValue(0) },
    routeLeg: { findMany: vi.fn().mockResolvedValue([]) },
    checklist: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    fuelRecord: { aggregate: vi.fn().mockResolvedValue({ _sum: { liters: null, totalCost: null } }) },
  };
  const today = { today: vi.fn().mockResolvedValue(day) };
  const expirations = { list: vi.fn().mockResolvedValue({ counts: { expired: 0, soon: 0 }, items: [] }) };
  return new ManagerPanelService(prisma as never, today as never, expirations as never);
}

describe('aba Gestão do app: ausentes hoje', () => {
  it('traz as ausências do painel do dia (sigla e nome da legenda)', async () => {
    const absences = [{ driverId: 'e2', name: 'Bruna Lima', code: 'FER', label: 'Férias' }];
    const out = await build({ scheduled: 1, started: 0, fronts: [], absences }).panel(new Date('2027-02-03T15:00:00Z'));
    expect(out.absences).toEqual(absences);
  });

  it('sem escala hoje: lista vazia', async () => {
    const out = await build(null).panel(new Date('2027-02-03T15:00:00Z'));
    expect(out.absences).toEqual([]);
  });
});
