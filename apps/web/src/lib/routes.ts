import { format } from 'date-fns';
import { csvSafe } from './csv';
import { dayBr } from './electromechanical';

/** Linha do relatório de km rodados (um trecho), como a API devolve em `/routes/report`. */
export interface RouteRow {
  id: string;
  tripId: string;
  kind: 'IDA' | 'VOLTA';
  routeLabel: string;
  originName: string | null;
  destinationName: string | null;
  /** AAAA-MM-DD no fuso da empresa. */
  day: string;
  startedAt: string;
  endedAt: string | null;
  startKm: number;
  endKm: number | null;
  kmDriven: number | null;
  /** Soma dos trechos encerrados da mesma viagem (ida e volta). */
  tripKm: number | null;
  status: 'OPEN' | 'DONE';
  /** Onde o celular estava ao sair e ao chegar (vazio sem permissão, sem sinal ou nas rotas antigas). */
  startPoint?: { lat: number; lng: number } | null;
  endPoint?: { lat: number; lng: number } | null;
  vehicle: { id: string; plate: string; prefix: string | null };
  /** Contrato do veículo. */
  contract: string | null;
  /** Frente de trabalho que o motorista escolheu ao iniciar a rota (vazia nas rotas antigas e nos contratos sem frentes). */
  workFront: { id: string; name: string } | null;
  driver: {
    id: string;
    name: string;
    matricula: string | null;
    jobTitle: string | null;
    departmentName: string | null;
    supervisorName: string | null;
    admissionDate: string | null;
  };
  checklist: { done: boolean; at: string | null };
}

export interface RouteReport {
  period: { from: string | null; to: string | null; timeZone: string };
  truncated: boolean;
  maxRows: number;
  rows: RouteRow[];
}

export interface RouteSummary {
  legs: number;
  openLegs: number;
  kmDriven: number;
  trips: number;
  drivers: number;
  daysWithoutChecklist: number;
}

export interface DriverTotal {
  driverId: string;
  name: string;
  matricula: string | null;
  jobTitle: string | null;
  departmentName: string | null;
  supervisorName: string | null;
  legs: number;
  openLegs: number;
  trips: number;
  kmDriven: number;
  daysWithRoute: number;
  daysWithoutChecklist: number;
}

/** Dias de rota sem checklist: um por motorista, veículo e dia (não por trecho). */
function daysWithoutChecklist(rows: RouteRow[]): number {
  return new Set(rows.filter((r) => !r.checklist.done).map((r) => `${r.driver.id}|${r.vehicle.id}|${r.day}`)).size;
}

/** Resumo das linhas mostradas (as filtradas na tela). */
export function summarizeRoutes(rows: RouteRow[]): RouteSummary {
  return {
    legs: rows.length,
    openLegs: rows.filter((r) => r.status === 'OPEN').length,
    kmDriven: rows.reduce((total, r) => total + (r.kmDriven ?? 0), 0),
    trips: new Set(rows.map((r) => r.tripId)).size,
    drivers: new Set(rows.map((r) => r.driver.id)).size,
    daysWithoutChecklist: daysWithoutChecklist(rows),
  };
}

/** Total por motorista, de quem rodou mais para quem rodou menos. */
export function driverTotals(rows: RouteRow[]): DriverTotal[] {
  const groups = new Map<string, RouteRow[]>();
  for (const row of rows) groups.set(row.driver.id, [...(groups.get(row.driver.id) ?? []), row]);
  return [...groups.values()]
    .map((list) => ({
      driverId: list[0].driver.id,
      name: list[0].driver.name,
      matricula: list[0].driver.matricula,
      jobTitle: list[0].driver.jobTitle,
      departmentName: list[0].driver.departmentName,
      supervisorName: list[0].driver.supervisorName,
      legs: list.length,
      openLegs: list.filter((r) => r.status === 'OPEN').length,
      trips: new Set(list.map((r) => r.tripId)).size,
      kmDriven: list.reduce((total, r) => total + (r.kmDriven ?? 0), 0),
      daysWithRoute: new Set(list.map((r) => r.day)).size,
      daysWithoutChecklist: daysWithoutChecklist(list),
    }))
    .sort((a, b) => b.kmDriven - a.kmDriven || a.name.localeCompare(b.name));
}

const time = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '');

/** Planilha por trecho: o motorista completo, a rota, os km e se ele fez o checklist do veículo no dia. */
export function routeExportRows(rows: RouteRow[]): string[][] {
  return [
    ['Data', 'Saída', 'Chegada', 'Motorista', 'Matrícula', 'Função', 'Setor', 'Supervisor', 'Admissão', 'Placa', 'Prefixo', 'Contrato', 'Frente de trabalho', 'Ida ou volta', 'Destino da rota', 'Origem', 'Destino', 'Km inicial', 'Km final', 'Km rodados', 'Km da viagem', 'Situação', 'Checklist do veículo no dia', 'Horário do checklist'],
    ...rows.map((r) => [
      dayBr(r.day),
      time(r.startedAt),
      time(r.endedAt),
      r.driver.name,
      r.driver.matricula ?? '',
      r.driver.jobTitle ?? '',
      r.driver.departmentName ?? '',
      r.driver.supervisorName ?? '',
      dayBr(r.driver.admissionDate),
      r.vehicle.plate,
      r.vehicle.prefix ?? '',
      r.contract ?? '',
      csvSafe(r.workFront?.name),
      r.kind === 'IDA' ? 'Ida' : 'Volta',
      csvSafe(r.routeLabel),
      csvSafe(r.originName),
      csvSafe(r.destinationName),
      String(r.startKm),
      r.endKm == null ? '' : String(r.endKm),
      r.kmDriven == null ? '' : String(r.kmDriven),
      r.tripKm == null ? '' : String(r.tripKm),
      r.status === 'DONE' ? 'Concluído' : 'Em andamento',
      r.checklist.done ? 'Sim' : 'Não',
      time(r.checklist.at),
    ]),
  ];
}

/** Planilha com o total de km de cada motorista no período. */
export function driverExportRows(totals: DriverTotal[]): string[][] {
  return [
    ['Motorista', 'Matrícula', 'Função', 'Setor', 'Supervisor', 'Destinos', 'Em andamento', 'Viagens', 'Km rodados', 'Dias com rota', 'Dias sem checklist'],
    ...totals.map((d) => [d.name, d.matricula ?? '', d.jobTitle ?? '', d.departmentName ?? '', d.supervisorName ?? '', String(d.legs), String(d.openLegs), String(d.trips), String(d.kmDriven), String(d.daysWithRoute), String(d.daysWithoutChecklist)]),
  ];
}

/** Uma viagem: a ida e a volta (os trechos com o mesmo tripId), para a lista e a linha do tempo. */
export interface RouteTrip {
  tripId: string;
  day: string;
  startedAt: string;
  endedAt: string | null;
  /** Destino da viagem (o da ida). */
  title: string;
  driver: RouteRow['driver'];
  /** Veículo do início da viagem. */
  vehicle: RouteRow['vehicle'];
  /** Veículos usados, na ordem (mais de um quando houve troca de veículo no caminho). */
  vehicles: RouteRow['vehicle'][];
  contract: string | null;
  workFront: { id: string; name: string } | null;
  /** Trechos em ordem de saída. */
  legs: RouteRow[];
  /** Soma dos trechos encerrados; null se nenhum terminou. */
  kmDriven: number | null;
  idaKm: number | null;
  voltaKm: number | null;
  /** OPEN: algum trecho em andamento. NO_RETURN: a ida terminou e a volta não começou. DONE: terminou com a volta. */
  status: 'OPEN' | 'NO_RETURN' | 'DONE';
  checklist: RouteRow['checklist'];
}

const sumKm = (legs: RouteRow[]) => {
  const done = legs.filter((l) => l.kmDriven != null);
  return done.length ? done.reduce((total, l) => total + (l.kmDriven ?? 0), 0) : null;
};

/** Agrupa os trechos por viagem; as mais recentes primeiro. */
export function groupTrips(rows: RouteRow[]): RouteTrip[] {
  const groups = new Map<string, RouteRow[]>();
  for (const row of rows) groups.set(row.tripId, [...(groups.get(row.tripId) ?? []), row]);
  return [...groups.values()]
    .map((group): RouteTrip => {
      const legs = [...group].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const first = legs[0];
      const last = legs[legs.length - 1];
      const ida = legs.find((l) => l.kind === 'IDA');
      return {
        tripId: first.tripId,
        day: first.day,
        startedAt: first.startedAt,
        endedAt: last.endedAt,
        title: ida?.destinationName ?? first.destinationName ?? first.originName ?? '—',
        driver: first.driver,
        vehicle: first.vehicle,
        vehicles: legs.reduce<RouteRow['vehicle'][]>((list, l) => (list.some((v) => v.id === l.vehicle.id) ? list : [...list, l.vehicle]), []),
        contract: first.contract,
        workFront: legs.find((l) => l.workFront)?.workFront ?? null,
        legs,
        kmDriven: sumKm(legs),
        idaKm: sumKm(legs.filter((l) => l.kind === 'IDA')),
        voltaKm: sumKm(legs.filter((l) => l.kind === 'VOLTA')),
        status: legs.some((l) => l.status === 'OPEN') ? 'OPEN' : last.kind === 'IDA' ? 'NO_RETURN' : 'DONE',
        checklist: legs.find((l) => l.checklist.done)?.checklist ?? first.checklist,
      };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** "35 min", "1 h 12 min", "2 h"; menos de um minuto vira "menos de 1 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (ms < 30_000 || minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Passo da linha do tempo de uma viagem: parada (ponto), trecho (faixa entre pontos) ou intervalo entre trechos. */
export type TimelineItem =
  | { type: 'stop'; key: string; title: string; time: string; km: number | null; tone: 'start' | 'arrive' | 'depart' | 'end' | 'open'; point?: { lat: number; lng: number } | null }
  | { type: 'leg'; key: string; kind: 'IDA' | 'VOLTA'; km: number | null; duration: string | null; open: boolean; plate?: string }
  | { type: 'pause'; key: string; text: string };

/** A viagem como linha do tempo: saída, trecho, chegada, parada, saída da volta, trecho e fim. */
export function buildTimeline(trip: RouteTrip): TimelineItem[] {
  const items: TimelineItem[] = [];
  const manyVehicles = trip.vehicles.length > 1;
  // Troca de veículo: o destino seguinte é do mesmo sentido (ida ou volta), em outro veículo.
  const swapAfter = (i: number) => {
    const next = trip.legs[i + 1];
    return !!next && next.kind === trip.legs[i].kind && next.vehicle.id !== trip.legs[i].vehicle.id ? next : null;
  };
  trip.legs.forEach((leg, i) => {
    const prev = trip.legs[i - 1];
    const swapped = i > 0 && swapAfter(i - 1) === leg;
    if (prev?.endedAt && !swapped) {
      const gap = Date.parse(leg.startedAt) - Date.parse(prev.endedAt);
      if (gap >= 60_000) items.push({ type: 'pause', key: `p${i}`, text: `Parada de ${formatDuration(gap)}` });
    }
    const leaving = swapped
      ? `Segue no ${leg.vehicle.plate}`
      : leg.originName ? `Saída de ${leg.originName}` : i === 0 ? 'Saída' : 'Saída para a volta';
    items.push({ type: 'stop', key: `s${i}`, title: leaving, time: time(leg.startedAt), km: leg.startKm, tone: i === 0 ? 'start' : 'depart', point: leg.startPoint ?? null });
    items.push({
      type: 'leg',
      key: `l${i}`,
      kind: leg.kind,
      km: leg.kmDriven,
      duration: leg.endedAt ? formatDuration(Date.parse(leg.endedAt) - Date.parse(leg.startedAt)) : null,
      open: !leg.endedAt,
      ...(manyVehicles ? { plate: leg.vehicle.plate } : {}),
    });
    if (leg.endedAt) {
      const lastLeg = i === trip.legs.length - 1;
      const next = swapAfter(i);
      const arriving = next
        ? `Troca de veículo${next.originName ? ` em ${next.originName}` : ''}: ${leg.vehicle.plate} → ${next.vehicle.plate}`
        : leg.kind === 'IDA' ? (leg.destinationName ? `Chegada em ${leg.destinationName}` : 'Chegada') : lastLeg ? 'Fim da rota' : 'Chegada';
      items.push({ type: 'stop', key: `e${i}`, title: arriving, time: time(leg.endedAt), km: leg.endKm, tone: leg.kind === 'VOLTA' ? 'end' : 'arrive', point: leg.endPoint ?? null });
    } else {
      items.push({ type: 'stop', key: `o${i}`, title: 'Em andamento', time: '', km: null, tone: 'open' });
    }
  });
  return items;
}

/** Link do Google Maps para o ponto (abre no app de mapas do celular). */
export const mapLink = (point: { lat: number; lng: number }) => `https://www.google.com/maps?q=${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
