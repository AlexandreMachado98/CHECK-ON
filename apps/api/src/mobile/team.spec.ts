import { describe, expect, it, vi } from 'vitest';
import { TeamService, teamState } from './team';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 7, h, m)); // 07/12/2026 (UTC); São Paulo = UTC-3
const veh = (plate: string) => ({ plate, prefix: null });

function build(opts: { account?: unknown; team?: unknown[]; all?: unknown[]; assignments?: unknown[]; anyAssignment?: number; checklists?: unknown[]; legs?: unknown[]; ncs?: unknown[]; marks?: unknown[]; legend?: unknown } = {}) {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue('account' in opts ? opts.account : { employeeId: 'sup' }) },
    employee: { findMany: vi.fn().mockResolvedValueOnce(opts.team ?? []).mockResolvedValueOnce(opts.all ?? []) },
    assignment: { findMany: vi.fn().mockResolvedValue(opts.assignments ?? []), count: vi.fn().mockResolvedValue(opts.anyAssignment ?? 0) },
    checklist: { findMany: vi.fn().mockResolvedValue(opts.checklists ?? []) },
    routeLeg: { findMany: vi.fn().mockResolvedValue(opts.legs ?? []) },
    nonConformity: { findMany: vi.fn().mockResolvedValue(opts.ncs ?? []), count: vi.fn().mockResolvedValue(2) },
    scheduleMark: { findMany: vi.fn().mockResolvedValue(opts.marks ?? []) },
    tenant: { findFirst: vi.fn().mockResolvedValue({ scheduleLegend: opts.legend ?? null }) },
  };
  return { service: new TeamService(prisma as never), prisma };
}

describe('Equipe do dia (supervisor no app)', () => {
  it('situação de cada motorista', () => {
    const base = { openLeg: false, legsToday: 0, checklistToday: false, scheduled: true, companyUsesSchedule: true };
    expect(teamState({ ...base, openLeg: true, legsToday: 1 })).toBe('EM_ROTA');
    expect(teamState({ ...base, legsToday: 2 })).toBe('ROTA_CONCLUIDA');
    expect(teamState({ ...base, checklistToday: true })).toBe('CHECKLIST_FEITO');
    expect(teamState(base)).toBe('NAO_INICIOU');
    expect(teamState({ ...base, scheduled: false })).toBe('FOLGA');
    expect(teamState({ ...base, scheduled: false, companyUsesSchedule: false })).toBe('NAO_INICIOU');
  });

  it('equipe do supervisor: escala, checklist, rota e situação; quem não começou vem primeiro', async () => {
    const { service, prisma } = build({
      team: [{ id: 'd1', name: 'Ana', matricula: '1' }, { id: 'd2', name: 'Bruno', matricula: '2' }, { id: 'd3', name: 'Carla', matricula: '3' }],
      anyAssignment: 3,
      assignments: [
        { driverId: 'd1', shiftStart: '07:00', shiftEnd: '16:00', destinationName: 'Obra', vehicle: veh('AAA1A11') },
        { driverId: 'd2', shiftStart: null, shiftEnd: null, destinationName: null, vehicle: null },
      ],
      checklists: [{ driverId: 'd1', completedAt: at(10, 5), vehicle: veh('AAA1A11') }],
      legs: [{ driverId: 'd1', kind: 'IDA', originName: 'Garagem', destinationName: 'Obra', startedAt: at(10, 30), endedAt: null, vehicle: veh('AAA1A11') }],
      ncs: [
        { id: 'n1', severity: 'MEDIUM', status: 'OPEN', createdAt: at(9), source: 'CHECKLIST', reportCategory: null, item: { text: 'Farol' }, answer: { itemText: 'Farol queimado' }, vehicle: veh('BBB2B22') },
        { id: 'n2', severity: 'CRITICAL', status: 'OPEN', createdAt: at(8), source: 'RELATO', reportCategory: 'FREIO', item: null, answer: null, vehicle: veh('AAA1A11') },
      ],
    });
    const res = await service.today('u1', at(15));
    expect(res.scope).toBe('MINHA_EQUIPE');
    expect(prisma.employee.findMany.mock.calls[0][0].where).toMatchObject({ supervisorId: 'sup' });
    expect(res.drivers.map((d) => `${d.driver.name}:${d.state}`)).toEqual(['Bruno:NAO_INICIOU', 'Ana:EM_ROTA', 'Carla:FOLGA']);
    const ana = res.drivers[1];
    expect(ana.assignment).toEqual({ vehicle: 'AAA1A11', shift: '07:00–16:00', destination: 'Obra' });
    expect(ana.checklist).toEqual({ at: '07:05', vehicle: 'AAA1A11' });
    expect(ana.route).toMatchObject({ open: true, text: 'Para Obra', startedAt: '07:30', endedAt: null });
    expect(res.summary).toMatchObject({ drivers: 3, inRoute: 1, notStarted: 1, off: 1, openNcs: 2, damageToday: 2 });
    expect(res.ncs.map((n) => n.text)).toEqual(['Avaria relatada: Freio', 'Farol queimado']);
  });

  it('sem equipe vinculada: todos os motoristas dos contratos dele (menos ele mesmo)', async () => {
    const { service, prisma } = build({ team: [], all: [{ id: 'd9', name: 'Zé', matricula: null }] });
    const res = await service.today('u1', at(15));
    expect(res.scope).toBe('CONTRATOS');
    expect(prisma.employee.findMany.mock.calls[1][0].where).toMatchObject({ isActive: true, id: { not: 'sup' } });
    expect(res.drivers[0]).toMatchObject({ state: 'NAO_INICIOU', checklist: null, route: null });
  });

  it('gestor sem colaborador vinculado: vê todos os motoristas dos contratos, sem erro', async () => {
    const { service, prisma } = build({ account: { employeeId: null }, team: [{ id: 'd9', name: 'Zé', matricula: null }] });
    const res = await service.today('u1', at(15));
    expect(res.scope).toBe('CONTRATOS');
    expect(prisma.employee.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.employee.findMany.mock.calls[0][0].where).not.toHaveProperty('id');
    expect(res.drivers).toHaveLength(1);
  });

  it('ausente pela escala (férias): fica como folga, com a sigla e o nome da legenda', async () => {
    const { service } = build({
      team: [{ id: 'd1', name: 'Ana', matricula: '1' }, { id: 'd2', name: 'Bruno', matricula: '2' }, { id: 'd3', name: 'Carla', matricula: '3' }],
      anyAssignment: 1,
      assignments: [{ driverId: 'd1', shiftStart: '07:00', shiftEnd: '16:00', destinationName: null, vehicle: null }],
      marks: [{ tenantId: 't1', driverId: 'd2', code: 'FER' }],
      legend: { FER: { label: 'Férias', kind: 'AUSENCIA' } },
    });
    const out = await service.today('u1', at(12));
    const by = (id: string) => out.drivers.find((r) => r.driver.id === id)!;
    expect(by('d2')).toMatchObject({ state: 'FOLGA', absence: { code: 'FER', label: 'Férias' } });
    expect(by('d3')).toMatchObject({ state: 'FOLGA', absence: null });
    expect(by('d1').absence).toBeNull();
    expect(out.summary).toMatchObject({ off: 2, absent: 1 });
  });

  it('ausência sem nenhuma escala no dia: ainda conta como ausente, não como "não começou"', async () => {
    const { service } = build({ team: [{ id: 'd1', name: 'Ana', matricula: '1' }], marks: [{ tenantId: 't1', driverId: 'd1', code: 'ATE' }] });
    const out = await service.today('u1', at(12));
    expect(out.drivers[0]).toMatchObject({ state: 'FOLGA', absence: { code: 'ATE', label: null } });
  });
});
