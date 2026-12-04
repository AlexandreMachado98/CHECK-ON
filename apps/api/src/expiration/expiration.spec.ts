import { describe, expect, it, vi } from 'vitest';
import { ExpirationService, daysBetween, expirationItem } from './expiration';
import { withDocumentDates } from '../vehicle/vehicle.service';
import { cnhNumberValue } from '../employee/cnh';

const tz = 'America/Sao_Paulo';
const subject = { type: 'EMPLOYEE' as const, id: 'e1', name: 'Ana' };

describe('Vencimentos', () => {
  it('conta os dias pelo calendário', () => {
    expect(daysBetween('2026-12-05', '2026-12-05')).toBe(0);
    expect(daysBetween('2026-12-05', '2027-01-04')).toBe(30);
    expect(daysBetween('2026-12-05', '2026-12-01')).toBe(-4);
  });

  it('entra no painel o que venceu ou vence no prazo; data com hora usa o dia no fuso da empresa', () => {
    expect(expirationItem('CNH', subject, new Date('2026-12-01T00:00:00Z'), '2026-12-05', 30, tz)).toMatchObject({ state: 'VENCIDO', daysLeft: -4, expiresAt: '2026-12-01', label: 'CNH' });
    expect(expirationItem('CNH', subject, new Date('2026-12-20T00:00:00Z'), '2026-12-05', 30, tz)).toMatchObject({ state: 'VENCE_EM_BREVE', daysLeft: 15 });
    expect(expirationItem('CNH', subject, new Date('2027-03-01T00:00:00Z'), '2026-12-05', 30, tz)).toBeNull();
    expect(expirationItem('CNH', subject, null, '2026-12-05', 30, tz)).toBeNull();
    // 02h UTC do dia 6 ainda é dia 5 em São Paulo.
    expect(expirationItem('INTEGRACAO_EMPRESA', subject, new Date('2026-12-06T02:00:00Z'), '2026-12-05', 30, tz, false)).toMatchObject({ daysLeft: 0 });
  });

  it('junta colaboradores e veículos, do mais atrasado para o que vence depois', async () => {
    const prisma = {
      employee: { findMany: vi.fn().mockResolvedValue([{ id: 'e1', name: 'Ana', cnhExpiresAt: new Date('2026-12-20T00:00:00Z'), companyIntegrationExpiresAt: null, clientIntegrationExpiresAt: null, trainings: [{ name: 'NR-35', expiresAt: new Date('2026-12-10T15:00:00Z') }] }]) },
      vehicle: { findMany: vi.fn().mockResolvedValue([{ id: 'v1', plate: 'ABC1D23', prefix: 'P-1', crlvExpiresAt: new Date('2026-11-30T00:00:00Z'), insuranceExpiresAt: null, tachographExpiresAt: new Date('2027-06-01T00:00:00Z'), emExpiresAt: null }]) },
    };
    const result = await new ExpirationService(prisma as never).list(30, new Date('2026-12-05T15:00:00Z'));
    expect(result.items.map((i) => `${i.kind}:${i.subject.name}:${i.daysLeft}`)).toEqual(['CRLV:ABC1D23 · P-1:-5', 'TREINAMENTO:Ana:5', 'CNH:Ana:15']);
    expect(result.items[1].label).toBe('Treinamento: NR-35');
    expect(result.counts).toEqual({ expired: 1, soon: 2 });
  });

  it('validade dos documentos do veículo vira data (meio-dia UTC) e vazio apaga; CNH guarda só dígitos', () => {
    expect(withDocumentDates({ crlvExpiresAt: '2027-03-10', insuranceExpiresAt: null })).toEqual({ crlvExpiresAt: new Date('2027-03-10T12:00:00Z'), insuranceExpiresAt: null });
    expect(cnhNumberValue(' 012.345.678-90 ')).toBe('01234567890');
    expect(cnhNumberValue('')).toBeNull();
    expect(cnhNumberValue(undefined)).toBeUndefined();
  });
});
