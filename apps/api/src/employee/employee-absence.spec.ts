import { describe, expect, it } from 'vitest';
import { absencesToday } from './employee.service';

describe('colaboradores: ausente hoje e até quando', () => {
  const m = (driverId: string, day: string, code: string) => ({ driverId, day, code });

  it('conta os dias seguidos com a mesma sigla a partir de hoje', () => {
    const out = absencesToday(
      [m('a', '2027-01-01', 'FER'), m('a', '2027-01-02', 'FER'), m('a', '2027-01-03', 'FER'), m('a', '2027-01-05', 'FER')],
      '2027-01-01',
    );
    expect(out.get('a')).toEqual({ code: 'FER', until: '2027-01-03' });
  });

  it('para quando a sigla muda (férias emendadas com atestado)', () => {
    const out = absencesToday([m('a', '2027-01-01', 'FER'), m('a', '2027-01-02', 'ATE')], '2027-01-01');
    expect(out.get('a')).toEqual({ code: 'FER', until: '2027-01-01' });
  });

  it('atravessa a virada do mês', () => {
    const out = absencesToday([m('a', '2027-01-31', 'FER'), m('a', '2027-02-01', 'FER')], '2027-01-31');
    expect(out.get('a')?.until).toBe('2027-02-01');
  });

  it('ausência só no futuro ou de outra pessoa: não está ausente hoje', () => {
    const out = absencesToday([m('a', '2027-01-04', 'FER'), m('b', '2027-01-01', 'ATE')], '2027-01-01');
    expect(out.has('a')).toBe(false);
    expect(out.get('b')).toEqual({ code: 'ATE', until: '2027-01-01' });
  });
});
