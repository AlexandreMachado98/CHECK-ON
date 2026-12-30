import { describe, expect, it } from 'vitest';
import { SUGGESTED_REQUIREMENTS, actionOverdue, nextCheckAfter, scheduleStatus, warnDaysFor } from './requirement-rules';

describe('Requisitos — prazo da verificação', () => {
  const today = '2026-12-10';

  it('atrasa no dia seguinte ao marcado, avisa 15 dias antes e fica em dia antes disso', () => {
    expect(scheduleStatus('2026-12-09', 90, today)).toMatchObject({ state: 'ATRASADA', daysLeft: -1 });
    expect(scheduleStatus('2026-12-10', 90, today)).toMatchObject({ state: 'VENCE_EM_BREVE', daysLeft: 0 });
    expect(scheduleStatus('2026-12-25', 90, today)).toMatchObject({ state: 'VENCE_EM_BREVE', daysLeft: 15 });
    expect(scheduleStatus('2026-12-26', 90, today)).toMatchObject({ state: 'EM_DIA', daysLeft: 16 });
  });

  it('periodicidade curta avisa com metade do intervalo', () => {
    expect(warnDaysFor(7)).toBe(3);
    expect(warnDaysFor(30)).toBe(15);
    expect(warnDaysFor(365)).toBe(15);
    expect(scheduleStatus('2026-12-14', 7, today).state).toBe('EM_DIA');
  });

  it('a próxima verificação conta da última feita', () => {
    expect(nextCheckAfter('2026-12-10', 30)).toBe('2027-01-09');
    expect(nextCheckAfter('2026-01-31T10:00:00Z', 365)).toBe('2027-01-31');
  });

  it('ação corretiva atrasa depois do prazo', () => {
    expect(actionOverdue('2026-12-09', today)).toBe(true);
    expect(actionOverdue('2026-12-10', today)).toBe(false);
    expect(actionOverdue(null, today)).toBe(false);
  });

  it('os requisitos sugeridos têm fonte, evidência e títulos únicos', () => {
    const titles = SUGGESTED_REQUIREMENTS.map((s) => s.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
    for (const s of SUGGESTED_REQUIREMENTS) {
      expect(s.source.length).toBeGreaterThan(5);
      expect(s.evidence.length).toBeGreaterThan(5);
    }
  });
});
