import { describe, expect, it } from 'vitest';
import { buildKmSummary, cleanPlace, kmDriven, legMaxKm, legProblem, localDay, routeLabel, type KmLeg } from './route-rules';

const now = new Date('2026-12-01T12:00:00Z');
const ida = { kind: 'IDA' as const, destinationName: 'Pátio Sul', startKm: 1000, startedAt: new Date('2026-12-01T10:00:00Z') };

describe('Rota — regras', () => {
  it('limpa o nome do lugar: espaços, vazio e tamanho', () => {
    expect(cleanPlace('  Pátio   Sul ')).toBe('Pátio Sul');
    expect(cleanPlace('   ')).toBeNull();
    expect(cleanPlace(undefined)).toBeNull();
    expect(cleanPlace('x'.repeat(300))).toHaveLength(120);
  });

  it('ida pede o destino; volta pede o ponto de partida', () => {
    expect(legProblem({ ...ida, destinationName: ' ' }, now)).toBe('Informe o nome do destino.');
    expect(legProblem({ ...ida, kind: 'VOLTA', destinationName: null, originName: '' }, now)).toBe('Informe o nome do ponto de partida.');
    expect(legProblem({ ...ida, kind: 'VOLTA', destinationName: null, originName: 'Pátio Sul' }, now)).toBeNull();
    expect(legProblem(ida, now)).toBeNull();
  });

  it('encerrar exige o km de chegada e o horário juntos, sem km menor nem horário anterior', () => {
    expect(legProblem({ ...ida, endKm: 1050 }, now)).toBe('Para encerrar o destino, informe o km de chegada e o horário juntos.');
    expect(legProblem({ ...ida, endedAt: new Date('2026-12-01T11:00:00Z') }, now)).toBe('Para encerrar o destino, informe o km de chegada e o horário juntos.');
    expect(legProblem({ ...ida, endKm: 999, endedAt: new Date('2026-12-01T11:00:00Z') }, now)).toBe('O km de chegada não pode ser menor que o km inicial.');
    expect(legProblem({ ...ida, endKm: 1050, endedAt: new Date('2026-12-01T09:00:00Z') }, now)).toBe('O horário de chegada é anterior ao de saída.');
    expect(legProblem({ ...ida, endKm: 1000, endedAt: new Date('2026-12-01T10:00:00Z') }, now)).toBeNull(); // 0 km é válido
    expect(legProblem({ ...ida, endKm: 1050, endedAt: new Date('2026-12-01T11:00:00Z') }, now)).toBeNull();
  });

  it('não aceita início mais de um dia no futuro (relógio errado)', () => {
    expect(legProblem({ ...ida, startedAt: new Date('2026-12-03T12:00:00Z') }, now)).toContain('futuro');
    expect(legProblem({ ...ida, startedAt: new Date('2026-12-02T11:00:00Z') }, now)).toBeNull();
  });

  it('km rodados só existem com o trecho encerrado', () => {
    expect(kmDriven({ startKm: 1000, endKm: null })).toBeNull();
    expect(kmDriven({ startKm: 1000, endKm: 1042 })).toBe(42);
    expect(kmDriven({ startKm: 1000, endKm: 1000 })).toBe(0);
  });

  it('o km do veículo passa a ser o maior entre a saída e a chegada', () => {
    expect(legMaxKm({ startKm: 1000 })).toBe(1000);
    expect(legMaxKm({ startKm: 1000, endKm: 1042 })).toBe(1042);
  });

  it('rótulo da rota no relatório', () => {
    expect(routeLabel({ kind: 'IDA', originName: null, destinationName: 'Pátio Sul' })).toBe('Para Pátio Sul');
    expect(routeLabel({ kind: 'VOLTA', originName: 'Pátio Sul', destinationName: null })).toBe('De Pátio Sul');
  });

  it('dia no fuso da empresa, não em UTC (22h em São Paulo ainda é o mesmo dia)', () => {
    expect(localDay(new Date('2026-12-02T01:30:00Z'), 'America/Sao_Paulo')).toBe('2026-12-01');
    expect(localDay(new Date('2026-12-02T03:30:00Z'), 'America/Sao_Paulo')).toBe('2026-12-02');
  });
});

describe('Rota — resumo de km para o painel', () => {
  const van1 = { id: 'v1', plate: 'AAA1A11', prefix: 'SM01' };
  const van2 = { id: 'v2', plate: 'BBB2B22', prefix: null };
  const norte = { id: 'f1', name: 'Frente Norte' };
  const sul = { id: 'f2', name: 'Frente Sul' };
  const leg = (over: Partial<KmLeg>): KmLeg => ({ day: '2026-12-01', tripId: 't1', km: 10, open: false, vehicle: van1, front: norte, contract: 'Obra A', ...over });

  it('a van não é fixa: a mesma van aparece em duas frentes, cada uma com o seu km', () => {
    const summary = buildKmSummary(
      [leg({ km: 40 }), leg({ tripId: 't2', km: 15, front: sul, day: '2026-12-02' }), leg({ tripId: 't3', km: 25, vehicle: van2 })],
      ['2026-12-01', '2026-12-02'],
    );
    expect(summary.totals).toEqual({ km: 80, trips: 3, vehicles: 2, legs: 3, openLegs: 0 });
    const norteRow = summary.byFront.find((f) => f.id === 'f1')!;
    expect(norteRow.km).toBe(65);
    expect(norteRow.vehicles.map((v) => [v.plate, v.km])).toEqual([['AAA1A11', 40], ['BBB2B22', 25]]);
    expect(summary.byFront.find((f) => f.id === 'f2')!.vehicles).toEqual([{ ...van1, km: 15, trips: 1 }]);
    const vanRow = summary.byVehicle.find((v) => v.id === 'v1')!;
    expect(vanRow.km).toBe(55);
    expect(vanRow.fronts).toEqual(['Frente Norte', 'Frente Sul']);
  });

  it('trecho em andamento não soma km; dias sem rota entram com zero; sem frente vira um grupo próprio', () => {
    const summary = buildKmSummary([leg({ km: null, open: true, front: null })], ['2026-11-30', '2026-12-01']);
    expect(summary.totals).toMatchObject({ km: 0, openLegs: 1 });
    expect(summary.byDay).toEqual([{ day: '2026-11-30', km: 0 }, { day: '2026-12-01', km: 0 }]);
    expect(summary.byFront[0]).toMatchObject({ id: null, name: 'Sem frente de trabalho' });
  });

  it('ordena frentes e veículos do maior km para o menor', () => {
    const summary = buildKmSummary([leg({ km: 5 }), leg({ tripId: 't2', km: 90, front: sul, vehicle: van2 })], ['2026-12-01']);
    expect(summary.byFront.map((f) => f.name)).toEqual(['Frente Sul', 'Frente Norte']);
    expect(summary.byVehicle.map((v) => v.plate)).toEqual(['BBB2B22', 'AAA1A11']);
  });
});

describe('unificar viagens duplicadas', () => {
  const at = (h: number) => new Date(`2026-12-10T${String(h).padStart(2, '0')}:00:00Z`);
  const leg = (over: Record<string, unknown>) => ({ id: 'x', tripId: 't', kind: 'IDA', driverId: 'd', vehicleId: 'v', workFrontId: null, originName: null, destinationName: 'Pátio Sul', startKm: 1000, endKm: null, startedAt: at(7), endedAt: null, ...over }) as never;

  it('duas idas abertas para o mesmo destino viram uma, com a saída mais cedo e a chegada informada', async () => {
    const { mergeTrips } = await import('./route-rules');
    const plan = mergeTrips([
      leg({ id: 'a', tripId: 't1', startKm: 1000, startedAt: at(7) }),
      leg({ id: 'b', tripId: 't2', startKm: 1003, startedAt: at(8), endKm: 1045, endedAt: at(9) }),
    ]);
    if (typeof plan === 'string') throw new Error(plan);
    expect(plan.tripId).toBe('t1');
    expect(plan.remove).toEqual(['b']);
    expect(plan.keep[0]).toMatchObject({ id: 'a', startKm: 1000, endKm: 1045, endedAt: at(9) });
  });

  it('a ida sem chegada termina onde a volta começou; a volta vem para a viagem que fica', async () => {
    const { mergeTrips } = await import('./route-rules');
    const plan = mergeTrips([
      leg({ id: 'a', tripId: 't1' }),
      leg({ id: 'b', tripId: 't2', startedAt: at(8) }),
      leg({ id: 'c', tripId: 't2', kind: 'VOLTA', destinationName: null, originName: 'Pátio Sul', startKm: 1040, startedAt: at(10), endKm: 1080, endedAt: at(11) }),
    ]);
    if (typeof plan === 'string') throw new Error(plan);
    expect(plan.keep.find((l) => l.kind === 'IDA')).toMatchObject({ endKm: 1040, endedAt: at(10) });
    expect(plan.keep.find((l) => l.kind === 'VOLTA')).toMatchObject({ id: 'c', tripId: 't1' });
    expect(plan.remove).toEqual(['b']);
  });

  it('recusa motoristas ou veículos diferentes', async () => {
    const { mergeTrips } = await import('./route-rules');
    expect(mergeTrips([leg({ id: 'a', tripId: 't1' }), leg({ id: 'b', tripId: 't2', driverId: 'e' })])).toContain('motoristas diferentes');
    expect(mergeTrips([leg({ id: 'a', tripId: 't1' }), leg({ id: 'b', tripId: 't2', vehicleId: 'w' })])).toContain('veículos diferentes');
    expect(mergeTrips([leg({ id: 'a', tripId: 't1' })])).toContain('duas viagens');
  });
});
