import { MAX_LEG_KM } from '../common/mileage';
/** Regras da rota (trechos de ida e volta com km). Funções puras, sem banco. */

export const ROUTE_KINDS = ['IDA', 'VOLTA'] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];
const IDA = 'IDA';
const VOLTA = 'VOLTA';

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
  if (hasEndKm !== hasEndedAt) return 'Para encerrar o destino, informe o km de chegada e o horário juntos.';
  if (hasEndKm && leg.endKm! < leg.startKm) return 'O km de chegada não pode ser menor que o km inicial.';
  if (hasEndKm && leg.endKm! - leg.startKm > MAX_LEG_KM) return `Mais de ${MAX_LEG_KM.toLocaleString('pt-BR')} km num trecho: confira o km de chegada (parece um número a mais).`;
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

/** Um trecho reduzido ao que o painel de km precisa. */
export interface KmLeg {
  day: string;
  tripId: string;
  km: number | null;
  open: boolean;
  vehicle: { id: string; plate: string; prefix: string | null };
  front: { id: string; name: string } | null;
  contract: string | null;
}

export interface KmSummary {
  totals: { km: number; trips: number; vehicles: number; legs: number; openLegs: number };
  byDay: { day: string; km: number }[];
  byFront: {
    id: string | null;
    name: string;
    contract: string | null;
    km: number;
    trips: number;
    vehicles: { id: string; plate: string; prefix: string | null; km: number; trips: number }[];
  }[];
  byVehicle: { id: string; plate: string; prefix: string | null; km: number; trips: number; fronts: string[] }[];
}

export const NO_FRONT_LABEL = 'Sem frente de trabalho';

/**
 * Km rodados por dia, por frente de trabalho (com as vans usadas em cada uma: a van não é fixa de uma frente)
 * e por veículo. Só trecho encerrado soma km; o dia sem rota entra com zero para o gráfico não ter buracos.
 */
export function buildKmSummary(legs: KmLeg[], days: string[]): KmSummary {
  const perDay = new Map(days.map((day) => [day, 0]));
  const fronts = new Map<string, { id: string | null; name: string; contract: string | null; km: number; trips: Set<string>; vehicles: Map<string, { id: string; plate: string; prefix: string | null; km: number; trips: Set<string> }> }>();
  const vehicles = new Map<string, { id: string; plate: string; prefix: string | null; km: number; trips: Set<string>; fronts: Set<string> }>();
  const allTrips = new Set<string>();
  let totalKm = 0;

  for (const leg of legs) {
    const km = leg.km ?? 0;
    totalKm += km;
    allTrips.add(leg.tripId);
    if (perDay.has(leg.day)) perDay.set(leg.day, (perDay.get(leg.day) ?? 0) + km);

    const frontKey = leg.front?.id ?? '-';
    const frontName = leg.front?.name ?? NO_FRONT_LABEL;
    const front = fronts.get(frontKey) ?? { id: leg.front?.id ?? null, name: frontName, contract: leg.contract, km: 0, trips: new Set<string>(), vehicles: new Map() };
    front.km += km;
    front.trips.add(leg.tripId);
    const inFront = front.vehicles.get(leg.vehicle.id) ?? { ...leg.vehicle, km: 0, trips: new Set<string>() };
    inFront.km += km;
    inFront.trips.add(leg.tripId);
    front.vehicles.set(leg.vehicle.id, inFront);
    fronts.set(frontKey, front);

    const vehicle = vehicles.get(leg.vehicle.id) ?? { ...leg.vehicle, km: 0, trips: new Set<string>(), fronts: new Set<string>() };
    vehicle.km += km;
    vehicle.trips.add(leg.tripId);
    vehicle.fronts.add(frontName);
    vehicles.set(leg.vehicle.id, vehicle);
  }

  return {
    totals: { km: totalKm, trips: allTrips.size, vehicles: vehicles.size, legs: legs.length, openLegs: legs.filter((leg) => leg.open).length },
    byDay: [...perDay].map(([day, km]) => ({ day, km })),
    byFront: [...fronts.values()]
      .map((front) => ({
        id: front.id,
        name: front.name,
        contract: front.contract,
        km: front.km,
        trips: front.trips.size,
        vehicles: [...front.vehicles.values()]
          .map((v) => ({ id: v.id, plate: v.plate, prefix: v.prefix, km: v.km, trips: v.trips.size }))
          .sort((a, b) => b.km - a.km || a.plate.localeCompare(b.plate)),
      }))
      .sort((a, b) => b.km - a.km || a.name.localeCompare(b.name)),
    byVehicle: [...vehicles.values()]
      .map((v) => ({ id: v.id, plate: v.plate, prefix: v.prefix, km: v.km, trips: v.trips.size, fronts: [...v.fronts].sort() }))
      .sort((a, b) => b.km - a.km || a.plate.localeCompare(b.plate)),
  };
}

export type MergeLeg = {
  id: string;
  tripId: string;
  kind: string;
  driverId: string;
  vehicleId: string;
  workFrontId: string | null;
  originName: string | null;
  destinationName: string | null;
  startKm: number;
  endKm: number | null;
  startedAt: Date;
  endedAt: Date | null;
};

export type MergePlan = {
  /** Viagem que fica (a que começou primeiro). */
  tripId: string;
  /** Trechos que ficam, já com os dados juntados. */
  keep: (Omit<MergeLeg, 'driverId'> & { tripId: string })[];
  /** Trechos duplicados que saem. */
  remove: string[];
};

/**
 * Junta viagens abertas por engano em duplicidade (ex.: a mesma ida aberta duas vezes) numa viagem só:
 * - fica a viagem que começou primeiro; em cada sentido (ida, volta) fica um trecho só;
 * - saída: a mais cedo e o menor km de saída; chegada: o maior km de chegada informado (com a hora dele);
 * - lugares e frente: o primeiro informado;
 * - a ida sem chegada, com volta, chega onde a volta começou (km e hora da saída da volta).
 * Recusa motoristas diferentes, veículos diferentes (troca de veículo se corrige trecho a trecho) e km incoerente.
 */
export function mergeTrips(legs: MergeLeg[]): MergePlan | string {
  const trips = new Set(legs.map((l) => l.tripId));
  if (trips.size < 2) return 'Escolha pelo menos duas viagens para unificar.';
  if (new Set(legs.map((l) => l.driverId)).size > 1) return 'As viagens são de motoristas diferentes. Só dá para unificar viagens do mesmo motorista.';
  if (new Set(legs.map((l) => l.vehicleId)).size > 1) return 'As viagens usam veículos diferentes. Se houve troca de veículo, corrija trecho a trecho.';
  const sorted = [...legs].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const tripId = sorted[0].tripId;
  const keep: MergePlan['keep'] = [];
  for (const kind of [IDA, VOLTA]) {
    const list = sorted.filter((l) => l.kind === kind);
    if (!list.length) continue;
    const base = list[0];
    const closed = list.filter((l) => l.endKm != null).sort((a, b) => (b.endKm ?? 0) - (a.endKm ?? 0));
    const first = <T>(pick: (l: MergeLeg) => T | null) => list.map(pick).find((v) => v != null && v !== '') ?? null;
    keep.push({
      id: base.id,
      tripId,
      kind,
      vehicleId: base.vehicleId,
      workFrontId: first((l) => l.workFrontId),
      originName: first((l) => l.originName),
      destinationName: first((l) => l.destinationName),
      startKm: Math.min(...list.map((l) => l.startKm)),
      endKm: closed[0]?.endKm ?? null,
      startedAt: base.startedAt,
      endedAt: closed[0]?.endedAt ?? null,
    });
  }
  const ida = keep.find((l) => l.kind === IDA);
  const volta = keep.find((l) => l.kind === VOLTA);
  if (ida && volta && ida.endKm == null) {
    ida.endKm = volta.startKm;
    ida.endedAt = volta.startedAt;
  }
  for (const l of keep) {
    if (l.endKm != null && l.endKm < l.startKm) return `O km de chegada ficaria menor que o de saída (${l.kind === IDA ? 'ida' : 'volta'}). Corrija os km antes de unificar.`;
  }
  const kept = new Set(keep.map((l) => l.id));
  return { tripId, keep, remove: legs.filter((l) => !kept.has(l.id)).map((l) => l.id) };
}
