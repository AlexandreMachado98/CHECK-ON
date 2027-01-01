import { describe, expect, it, vi } from 'vitest';
import { TodayService } from './today';

function build(opts: { assignments?: unknown[]; marks?: unknown[]; ahead?: unknown[] }) {
  const empty = vi.fn().mockResolvedValue([]);
  const prisma = {
    employee: { count: vi.fn().mockResolvedValue(3) },
    assignment: { findMany: vi.fn().mockResolvedValue(opts.assignments ?? []) },
    checklist: { findMany: empty },
    routeLeg: { findMany: empty },
    vehicle: { findMany: empty },
    nonConformity: { findMany: empty },
    submissionIssue: { findMany: empty },
    // 1ª chamada: as marcas de hoje; 2ª: as dos dias seguintes (para saber até quando).
    scheduleMark: { findMany: vi.fn().mockResolvedValueOnce(opts.marks ?? []).mockResolvedValue(opts.ahead ?? []) },
    tenant: { findFirst: vi.fn().mockResolvedValue({ scheduleLegend: { FER: { label: 'Férias', kind: 'AUSENCIA', color: 'azul' } } }) },
  };
  return { service: new TodayService(prisma as never), prisma };
}

describe('painel do dia: ausentes hoje', () => {
  it('lista as ausências marcadas hoje com a sigla e o nome da legenda', async () => {
    const { service, prisma } = build({
      assignments: [{ driverId: 'e1', shiftStart: '07:00', workFront: { name: 'Norte' }, destinationName: null }],
      marks: [
        { tenantId: 't1', code: 'FER', driverId: 'e2', driver: { name: 'Bruna Lima' } },
        { tenantId: 't1', code: 'AT', driverId: 'e3', driver: { name: 'Caio Reis' } },
      ],
      // Bruna segue de férias até 05/02; Caio volta amanhã (no dia 4 há outra sigla).
      ahead: [
        { driverId: 'e2', day: new Date('2027-02-04T00:00:00Z'), code: 'FER' },
        { driverId: 'e2', day: new Date('2027-02-05T00:00:00Z'), code: 'FER' },
        { driverId: 'e3', day: new Date('2027-02-04T00:00:00Z'), code: 'FER' },
      ],
    });
    const out = await service.today(new Date('2027-02-03T15:00:00Z'));
    expect(out.schedule?.absences).toEqual([
      { driverId: 'e2', name: 'Bruna Lima', code: 'FER', label: 'Férias', until: '2027-02-05' },
      { driverId: 'e3', name: 'Caio Reis', code: 'AT', label: null, until: '2027-02-03' },
    ]);
    // A legenda vem da empresa das próprias marcas.
    expect(prisma.tenant.findFirst).toHaveBeenCalledWith({ where: { id: 't1' }, select: { scheduleLegend: true } });
  });

  it('só ausências (ninguém escalado): o quadro da escala aparece; ausência de quem não é motorista não muda a meta', async () => {
    const { service } = build({ marks: [{ tenantId: 't1', code: 'FER', driverId: 'e2', driver: { name: 'Bruna Lima' } }] });
    const out = await service.today(new Date('2027-02-03T15:00:00Z'));
    expect(out.schedule).toMatchObject({ scheduled: 0, absences: [{ code: 'FER' }] });
    expect(out.notStarted.usesSchedule).toBe(false);
    expect(out.checklists.expected).toBe(3);
  });

  it('sem escala no dia: motorista ausente sai da meta de checklists e de "não começaram"', async () => {
    const motorista = (name: string) => ({ name, jobTitle: 'MOTORISTA', user: null });
    const { service } = build({
      marks: [
        { tenantId: 't1', code: 'FER', driverId: 'e2', driver: motorista('Bruna Lima') },
        // Colaborador que não é motorista não estava na meta.
        { tenantId: 't1', code: 'FER', driverId: 'e9', driver: { name: 'Rita (RH)', jobTitle: 'ADMINISTRATIVO', user: { role: { name: 'GESTOR' } } } },
      ],
    });
    const out = await service.today(new Date('2027-02-03T15:00:00Z'));
    expect(out.checklists.expected).toBe(2);
    expect(out.notStarted).toMatchObject({ count: 2, usesSchedule: false });
  });

  it('sem escala e sem ausências: sem quadro da escala', async () => {
    const { service, prisma } = build({});
    expect((await service.today(new Date('2027-02-03T15:00:00Z'))).schedule).toBeNull();
    expect(prisma.tenant.findFirst).not.toHaveBeenCalled();
  });
});
