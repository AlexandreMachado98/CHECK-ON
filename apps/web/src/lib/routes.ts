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
  vehicle: { id: string; plate: string; prefix: string | null };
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
    ['Data', 'Saída', 'Chegada', 'Motorista', 'Matrícula', 'Função', 'Setor', 'Supervisor', 'Admissão', 'Placa', 'Prefixo', 'Trecho', 'Rota', 'Origem', 'Destino', 'Km inicial', 'Km final', 'Km rodados', 'Km da viagem', 'Situação', 'Checklist do veículo no dia', 'Horário do checklist'],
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
    ['Motorista', 'Matrícula', 'Função', 'Setor', 'Supervisor', 'Trechos', 'Em andamento', 'Viagens', 'Km rodados', 'Dias com rota', 'Dias sem checklist'],
    ...totals.map((d) => [d.name, d.matricula ?? '', d.jobTitle ?? '', d.departmentName ?? '', d.supervisorName ?? '', String(d.legs), String(d.openLegs), String(d.trips), String(d.kmDriven), String(d.daysWithRoute), String(d.daysWithoutChecklist)]),
  ];
}
