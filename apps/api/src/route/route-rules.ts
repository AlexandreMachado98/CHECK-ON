/** Regras da rota (trechos de ida e volta com km). Funções puras, sem banco. */

export const ROUTE_KINDS = ['IDA', 'VOLTA'] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

export const MAX_PLACE_LENGTH = 120;
/** Tolerância para o relógio do celular adiantado: um trecho não pode começar mais de 1 dia no futuro. */
export const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;

/** Nome do destino ou do ponto de partida: sem espaços sobrando; vazio vira null. */
export function cleanPlace(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, MAX_PLACE_LENGTH) : null;
}

export interface LegInput {
  kind: RouteKind;
  originName?: string | null;
  destinationName?: string | null;
  startKm: number;
  endKm?: number | null;
  startedAt: Date;
  endedAt?: Date | null;
}

/** Mensagem do primeiro problema do trecho, ou null se está certo. */
export function legProblem(leg: LegInput, now: Date): string | null {
  if (leg.kind === 'IDA' && !cleanPlace(leg.destinationName)) return 'Informe o nome do destino.';
  if (leg.kind === 'VOLTA' && !cleanPlace(leg.originName)) return 'Informe o nome do ponto de partida.';
  if (leg.startedAt.getTime() > now.getTime() + MAX_FUTURE_MS) return 'A data e hora de início está no futuro. Confira o relógio do celular.';
  const hasEndKm = leg.endKm != null;
  const hasEndedAt = leg.endedAt != null;
  if (hasEndKm !== hasEndedAt) return 'Para encerrar o trecho, informe o km de chegada e o horário juntos.';
  if (hasEndKm && leg.endKm! < leg.startKm) return 'O km de chegada não pode ser menor que o km inicial.';
  if (hasEndedAt && leg.endedAt!.getTime() < leg.startedAt.getTime()) return 'O horário de chegada é anterior ao de saída.';
  return null;
}

/** Km rodados no trecho; null enquanto ele está em andamento. */
export function kmDriven(leg: { startKm: number; endKm: number | null }): number | null {
  return leg.endKm == null ? null : leg.endKm - leg.startKm;
}

/** "Para Pátio Sul" (ida) ou "De Pátio Sul" (volta): o nome que aparece no relatório. */
export function routeLabel(leg: { kind: string; originName: string | null; destinationName: string | null }): string {
  return leg.kind === 'IDA' ? `Para ${leg.destinationName ?? '—'}` : `De ${leg.originName ?? '—'}`;
}

/** Dia (AAAA-MM-DD) de um instante no fuso informado. */
export function localDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Maior km entre o início e a chegada do trecho: é o km que o veículo passa a ter. */
export function legMaxKm(leg: { startKm: number; endKm?: number | null }): number {
  return Math.max(leg.startKm, leg.endKm ?? 0);
}
