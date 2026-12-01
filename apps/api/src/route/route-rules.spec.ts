import { describe, expect, it } from 'vitest';
import { cleanPlace, kmDriven, legMaxKm, legProblem, localDay, routeLabel } from './route-rules';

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
    expect(legProblem({ ...ida, endKm: 1050 }, now)).toBe('Para encerrar o trecho, informe o km de chegada e o horário juntos.');
    expect(legProblem({ ...ida, endedAt: new Date('2026-12-01T11:00:00Z') }, now)).toBe('Para encerrar o trecho, informe o km de chegada e o horário juntos.');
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
