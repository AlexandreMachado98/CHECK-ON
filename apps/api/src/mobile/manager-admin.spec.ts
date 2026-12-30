import { describe, expect, it } from 'vitest';
import { EXPIRATION_FIELDS, planSummary, twoOrMoreOff, usualHours } from './manager-admin';

describe('usualHours', () => {
  it('pega o horário mais frequente da pessoa', () => {
    expect(usualHours([
      { start: '07:00', end: '16:00' },
      { start: '14:00', end: '22:00' },
      { start: '07:00', end: '16:00' },
    ])).toEqual({ start: '07:00', end: '16:00' });
  });

  it('sem horário registrado, não sugere nada', () => {
    expect(usualHours([{ start: null, end: null }])).toBeNull();
    expect(usualHours([])).toBeNull();
  });
});

describe('twoOrMoreOff', () => {
  it('aceita só escalas com duas folgas ou mais', () => {
    expect(twoOrMoreOff('5X2')).toBe(true);
    expect(twoOrMoreOff('4X2')).toBe(true);
    expect(twoOrMoreOff('6X1')).toBe(false);
    expect(twoOrMoreOff(null)).toBe(false);
    expect(twoOrMoreOff('XYZ')).toBe(false);
  });
});

describe('planSummary', () => {
  it('resume a prévia sem a grade dos dias', () => {
    const r = planSummary({
      saved: false,
      from: '2027-01-01',
      to: '2027-01-31',
      rows: [{ id: 'a', name: 'Ana', relief: false, front: 'F1', scale: '5X2', workDays: 22, sundaysOff: 2, cells: {} } as never],
      gaps: [{ day: '2027-01-02', missing: 2, front: 'F1', letter: '07:00–16:00' }],
      extraReliefNeeded: 1,
      issues: [{ id: 'a', name: 'Ana', errors: [{ message: '7 dias seguidos' }] }],
    });
    expect(r.gapCount).toBe(2);
    expect(r.written).toBe(0);
    expect(r.issues).toEqual(['Ana: 7 dias seguidos']);
    expect(r.rows[0]).not.toHaveProperty('cells');
  });
});

describe('EXPIRATION_FIELDS', () => {
  it('liga cada vencimento ao campo do cadastro certo', () => {
    expect(EXPIRATION_FIELDS.EMPLOYEE.CNH).toBe('cnhExpiresAt');
    expect(EXPIRATION_FIELDS.VEHICLE.CRLV).toBe('crlvExpiresAt');
    expect((EXPIRATION_FIELDS.EMPLOYEE as Record<string, string>).CRLV).toBeUndefined();
  });
});
