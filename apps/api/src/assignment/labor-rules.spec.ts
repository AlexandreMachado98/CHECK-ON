import { describe, expect, it } from 'vitest';
import { checkSchedule, weeklyLimit, workedHours, type ScheduleDay } from './labor-rules';

const day = (d: string, start = '07:00', end = '16:00'): ScheduleDay => ({ day: d, start, end });
const range = (from: string, to: string, skip: number[] = [], start = '07:00', end = '16:00') => {
  const out: ScheduleDay[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (!skip.includes(d.getUTCDay())) out.push(day(d.toISOString().slice(0, 10), start, end));
  }
  return out;
};
const codes = (issues: { code: string; severity: string }[]) => issues.map((i) => `${i.code}:${i.severity}`);

describe('Escala conforme a lei', () => {
  it('horas do turno tiram o intervalo de refeição; turno que vira a noite conta certo', () => {
    expect(workedHours(day('2026-12-01', '07:00', '16:00'))).toBe(8); // 9 h - 1 h de almoço
    expect(workedHours(day('2026-12-01', '22:00', '06:00'))).toBe(7);
    expect(workedHours(day('2026-12-01', '08:00', '13:00'))).toBe(4.75);
    expect(workedHours({ day: '2026-12-01' })).toBeNull();
  });

  it('limite semanal: 44 h, 42 h a partir de 16/12/2026 e 40 h a partir de 16/12/2027', () => {
    expect(weeklyLimit('2026-12-14')).toBe(44);
    expect(weeklyLimit('2026-12-21')).toBe(42);
    expect(weeklyLimit('2027-12-20')).toBe(40);
  });

  it('jornada: 9 h é alerta de hora extra; 11 h é erro', () => {
    expect(codes(checkSchedule([day('2026-11-03', '07:00', '17:00')], '2026-11-01', '2026-11-30'))).toContain('JORNADA_EXTRA:ALERTA');
    expect(codes(checkSchedule([day('2026-11-03', '06:00', '18:00')], '2026-11-01', '2026-11-30'))).toContain('JORNADA_EXCEDIDA:ERRO');
  });

  it('descanso entre jornadas menor que 11 h é erro', () => {
    const issues = checkSchedule([day('2026-11-03', '10:00', '22:00'), day('2026-11-04', '06:00', '14:00')], '2026-11-01', '2026-11-30');
    expect(issues.find((i) => i.code === 'INTERJORNADA')).toMatchObject({ severity: 'ERRO', day: '2026-11-04' });
  });

  it('antes de 16/12/2026 a 6x1 com folga no domingo é válida (sem erros)', () => {
    const nov = range('2026-11-01', '2026-11-30', [0]);
    expect(checkSchedule(nov, '2026-11-01', '2026-11-30').filter((i) => i.severity === 'ERRO')).toEqual([]);
  });

  it('a partir de 16/12/2026 a 6x1 vira erro (média de 2 folgas por semana); 5x2 passa', () => {
    const jan6x1 = range('2027-01-01', '2027-01-31', [0]);
    expect(codes(checkSchedule(jan6x1, '2027-01-01', '2027-01-31'))).toContain('FOLGAS_SEMANAIS:ERRO');
    const jan5x2 = range('2027-01-01', '2027-01-31', [0, 6], '07:00', '15:24'); // 7,4 h x 5 = 37 h
    expect(checkSchedule(jan5x2, '2027-01-01', '2027-01-31').filter((i) => i.severity === 'ERRO')).toEqual([]);
  });

  it('sete dias seguidos sem folga é erro, também na virada do mês (dias anteriores no contexto)', () => {
    const context = range('2026-11-26', '2026-11-30');
    const issues = checkSchedule(range('2026-12-01', '2026-12-03'), '2026-12-01', '2026-12-31', context);
    expect(issues.find((i) => i.code === 'SEM_FOLGA_7_DIAS')).toMatchObject({ severity: 'ERRO', day: '2026-12-02' });
  });

  it('folga com menos de 35 h de descanso é erro; dia sem horário vira alerta', () => {
    const issues = checkSchedule([day('2026-11-03', '10:00', '23:00'), day('2026-11-05', '05:00', '12:00')], '2026-11-01', '2026-11-30');
    expect(issues.find((i) => i.code === 'DSR_35H')).toMatchObject({ severity: 'ERRO', day: '2026-11-04' });
    expect(codes(checkSchedule([{ day: '2026-11-03' }], '2026-11-01', '2026-11-30'))).toContain('SEM_HORARIO:ALERTA');
  });

  it('mês sem nenhum domingo de folga gera alerta', () => {
    const nov = range('2026-11-01', '2026-11-30', [1]); // folga às segundas
    expect(codes(checkSchedule(nov, '2026-11-01', '2026-11-30'))).toContain('SEM_DOMINGO:ALERTA');
  });
});

describe('escalas de trabalho', () => {
  it('limite do mês segue o limite da semana em cada dia', async () => {
    const { monthLimit, scaleOf } = await import('./labor-rules');
    const nov = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
    expect(monthLimit(nov)).toBeCloseTo((44 / 7) * 30, 1);
    expect(scaleOf('12X36')?.agreement).toBe(true);
    expect(scaleOf('6X1')?.until).toBe('2026-12-15');
    expect(scaleOf('9X9')).toBeNull();
  });
});
