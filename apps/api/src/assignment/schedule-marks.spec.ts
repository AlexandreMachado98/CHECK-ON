import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AssignmentService, dayDate, isCustomCode, legendItems } from './assignment';

const driver = '11111111-1111-4111-8111-111111111111';
const LEGEND = { F: 'Folga', FE: { label: 'Férias', kind: 'AUSENCIA', color: 'azul' }, TR: { label: 'Treinamento', kind: 'TRABALHO', color: 'roxo' } };

function build(opts: { legend?: unknown; work?: number; marks?: number; workCode?: number; mark?: unknown } = {}) {
  const prisma = {
    tenant: { findUnique: vi.fn().mockResolvedValue({ scheduleLegend: 'legend' in opts ? opts.legend : LEGEND }), update: vi.fn().mockResolvedValue({}) },
    employee: { findFirst: vi.fn().mockResolvedValue({ id: driver, name: 'Ana Souza' }) },
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestor Ana' }) },
    vehicle: { findFirst: vi.fn() },
    workFront: { findFirst: vi.fn() },
    assignment: {
      count: vi.fn().mockResolvedValue(opts.workCode ?? opts.work ?? 0),
      deleteMany: vi.fn().mockResolvedValue({ count: opts.work ?? 0 }),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(({ create }) => Promise.resolve({ id: 'a1', ...create })),
    },
    scheduleMark: {
      count: vi.fn().mockResolvedValue(opts.marks ?? 0),
      deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      findFirst: vi.fn().mockResolvedValue(opts.mark ?? null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const cls = { get: vi.fn().mockReturnValue('t1') };
  return { service: new AssignmentService(prisma as never, cls as never), prisma };
}

describe('legenda da escala com siglas da empresa', () => {
  it('lê o formato antigo (texto) e o novo (tipo e cor); siglas da empresa antigas viram ausência em cinza', () => {
    expect(legendItems({ F: 'Folga remunerada', AT: 'Atestado', ...LEGEND })).toEqual([
      { code: 'F', label: 'Folga', kind: null, color: null },
      { code: 'AT', label: 'Atestado', kind: 'AUSENCIA', color: 'cinza' },
      { code: 'FE', label: 'Férias', kind: 'AUSENCIA', color: 'azul' },
      { code: 'TR', label: 'Treinamento', kind: 'TRABALHO', color: 'roxo' },
    ]);
    expect(legendItems({ T1: 'Manhã' })).toEqual([{ code: 'T1', label: 'Manhã', kind: null, color: null }]);
    expect(['F', 'T', 'T2', 'D', 'DN'].some(isCustomCode)).toBe(false);
    expect(isCustomCode('FE')).toBe(true);
  });

  it('grava tipo e cor das siglas da empresa e só o texto das fixas e dos turnos', async () => {
    const { service, prisma } = build({ legend: {} });
    await service.saveLegend({ items: [{ code: 'f', label: ' Folga  semanal ' }, { code: 't1', label: 'Manhã' }, { code: 'at ', label: 'Atestado', kind: 'AUSENCIA', color: 'vermelho' }] });
    expect(prisma.tenant.update.mock.calls[0][0].data.scheduleLegend).toEqual({ F: 'Folga semanal', T1: 'Manhã', AT: { label: 'Atestado', kind: 'AUSENCIA', color: 'vermelho' } });
  });

  it('recusa sigla reservada, repetida ou com símbolos', async () => {
    await expect(build().service.saveLegend({ items: [{ code: 'DN', label: 'Dia e noite' }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.saveLegend({ items: [{ code: 'FE', label: 'Férias' }, { code: 'fe', label: 'Férias 2' }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.saveLegend({ items: [{ code: 'F-E', label: 'Férias' }] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sigla usada na escala não sai da legenda nem muda de tipo', async () => {
    const used = build({ marks: 4 });
    await expect(used.service.saveLegend({ items: [{ code: 'TR', label: 'Treinamento', kind: 'TRABALHO' }] })).rejects.toThrow('A sigla FE está em 4 dias da escala');
    await expect(build({ workCode: 2 }).service.saveLegend({ items: [{ code: 'FE', label: 'Férias', kind: 'AUSENCIA' }, { code: 'TR', label: 'Treino', kind: 'AUSENCIA' }] })).rejects.toThrow('Para mudar o tipo');
    // Trocar só o texto ou a cor pode.
    const ok = build({ marks: 4 });
    await ok.service.saveLegend({ items: [{ code: 'FE', label: 'Férias anuais', kind: 'AUSENCIA', color: 'verde' }, { code: 'TR', label: 'Treinamento', kind: 'TRABALHO' }] });
    expect(ok.prisma.tenant.update).toHaveBeenCalled();
  });
});

describe('ausências marcadas na escala', () => {
  it('marca o período inteiro com a sigla e quem marcou', async () => {
    const { service, prisma } = build();
    expect(await service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-06', code: 'fe', notes: ' Férias  de janeiro ' }, 'u1')).toEqual({ marked: 3, removedMarks: 0, removedWork: 0 });
    const data = prisma.scheduleMark.createMany.mock.calls[0][0].data;
    expect(data.map((d: { day: Date }) => d.day)).toEqual([dayDate('2027-01-04'), dayDate('2027-01-05'), dayDate('2027-01-06')]);
    expect(data[0]).toMatchObject({ tenantId: 't1', driverId: driver, code: 'FE', notes: 'Férias de janeiro', updatedByName: 'Gestor Ana' });
  });

  it('com trabalho no período, pede confirmação; confirmado, troca o trabalho pela ausência', async () => {
    const first = build({ work: 2 });
    await expect(first.service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-08', code: 'FE' }, 'u1')).rejects.toBeInstanceOf(ConflictException);
    expect(first.prisma.scheduleMark.createMany).not.toHaveBeenCalled();
    const again = build({ work: 2 });
    expect(await again.service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-08', code: 'FE', replaceWork: true }, 'u1')).toMatchObject({ marked: 5, removedWork: 2 });
  });

  it('sem sigla tira as marcas; sigla de trabalho ou fora da legenda não marca ausência', async () => {
    const { service, prisma } = build();
    expect(await service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-06', code: null }, 'u1')).toEqual({ marked: 0, removedMarks: 3, removedWork: 0 });
    expect(prisma.scheduleMark.createMany).not.toHaveBeenCalled();
    await expect(build().service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-06', code: 'TR' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.mark({ driverId: driver, from: '2027-01-04', to: '2027-01-06', code: 'XX' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.mark({ driverId: driver, from: '2027-01-06', to: '2027-01-04', code: 'FE' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('dia de trabalho grava a sigla de trabalho; dia com ausência marcada recusa escalar', async () => {
    const { service, prisma } = build();
    await service.save({ day: '2027-01-04', driverId: driver, shiftStart: '07:00', shiftEnd: '16:00', code: 'tr' }, 'u1');
    expect(prisma.assignment.upsert.mock.calls[0][0].create).toMatchObject({ code: 'TR' });
    await expect(build().service.save({ day: '2027-01-04', driverId: driver, shiftStart: '07:00', shiftEnd: '16:00', code: 'FE' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    const marked = build({ mark: { day: dayDate('2027-01-04'), code: 'FE' } });
    await expect(marked.service.save({ day: '2027-01-04', driverId: driver, shiftStart: '07:00', shiftEnd: '16:00' }, 'u1')).rejects.toThrow('Dia 04/01 está marcado como FE (Férias)');
  });
});
