import { format } from 'date-fns';
import { csvSafe } from './csv';
import { dayBr } from './electromechanical';
import type { RouteRow } from './routes';

/** Nome do grupo das rotas feitas sem frente de trabalho (rotas antigas ou contratos sem frentes). */
export const NO_FRONT = 'Sem frente de trabalho';

/** Uma van dentro de uma frente de trabalho, com todos os registros de km dela naquela frente. */
export interface FrontVehicle {
  vehicleId: string;
  plate: string;
  prefix: string | null;
  km: number;
  trips: number;
  days: number;
  /** Trechos em ordem de data e hora. */
  legs: RouteRow[];
}

/** Uma frente de trabalho com as vans usadas nela e os totais. */
export interface FrontBlock {
  key: string;
  name: string;
  contract: string | null;
  km: number;
  trips: number;
  days: number;
  drivers: number;
  openLegs: number;
  vehicles: FrontVehicle[];
}

const time = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '');
const byStart = (a: RouteRow, b: RouteRow) => a.startedAt.localeCompare(b.startedAt);

/**
 * Agrupa os trechos por frente de trabalho e, dentro de cada uma, por veículo. A van não é fixa de uma frente:
 * a mesma placa pode aparecer em mais de uma frente, cada uma com o km rodado nela. Da que mais rodou para a que menos rodou.
 */
export function frontTotals(rows: RouteRow[]): FrontBlock[] {
  const groups = new Map<string, RouteRow[]>();
  for (const row of rows) {
    const key = row.workFront?.id ?? '-';
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const byVehicle = new Map<string, RouteRow[]>();
      for (const row of list) byVehicle.set(row.vehicle.id, [...(byVehicle.get(row.vehicle.id) ?? []), row]);
      const vehicles: FrontVehicle[] = [...byVehicle.values()]
        .map((legs) => {
          const sorted = [...legs].sort(byStart);
          return {
            vehicleId: sorted[0].vehicle.id,
            plate: sorted[0].vehicle.plate,
            prefix: sorted[0].vehicle.prefix,
            km: sorted.reduce((total, r) => total + (r.kmDriven ?? 0), 0),
            trips: new Set(sorted.map((r) => r.tripId)).size,
            days: new Set(sorted.map((r) => r.day)).size,
            legs: sorted,
          };
        })
        .sort((a, b) => b.km - a.km || a.plate.localeCompare(b.plate));
      const contracts = [...new Set(list.map((r) => r.contract).filter((c): c is string => !!c))];
      return {
        key,
        name: list[0].workFront?.name ?? NO_FRONT,
        contract: contracts.length ? contracts.join(', ') : null,
        km: vehicles.reduce((total, v) => total + v.km, 0),
        trips: new Set(list.map((r) => r.tripId)).size,
        days: new Set(list.map((r) => r.day)).size,
        drivers: new Set(list.map((r) => r.driver.id)).size,
        openLegs: list.filter((r) => r.status === 'OPEN').length,
        vehicles,
      };
    })
    .sort((a, b) => b.km - a.km || a.name.localeCompare(b.name));
}

/** Placa → nomes das frentes onde a van rodou, só das que rodaram em mais de uma frente. */
export function sharedVans(blocks: FrontBlock[]): Map<string, string[]> {
  const fronts = new Map<string, string[]>();
  for (const block of blocks) for (const vehicle of block.vehicles) fronts.set(vehicle.plate, [...(fronts.get(vehicle.plate) ?? []), block.name]);
  return new Map([...fronts].filter(([, names]) => names.length > 1));
}

/** Totais gerais das frentes mostradas (para os cartões do relatório e do PDF). */
export function frontOverview(blocks: FrontBlock[]) {
  return {
    km: blocks.reduce((total, b) => total + b.km, 0),
    trips: blocks.reduce((total, b) => total + b.trips, 0),
    vehicles: new Set(blocks.flatMap((b) => b.vehicles.map((v) => v.vehicleId))).size,
    fronts: blocks.filter((b) => b.name !== NO_FRONT).length,
  };
}

/** "164.513" (milhar com ponto), como o pessoal lê no dia a dia. */
export function km(value: number): string {
  return value.toLocaleString('pt-BR');
}

/** Planilha do relatório: uma linha por registro de km, agrupada por frente de trabalho e por van. */
export function frontExportRows(blocks: FrontBlock[]): string[][] {
  const rows: string[][] = [];
  for (const block of blocks) {
    for (const vehicle of block.vehicles) {
      for (const r of vehicle.legs) {
        rows.push([
          csvSafe(block.name),
          block.contract ?? '',
          vehicle.plate,
          vehicle.prefix ?? '',
          dayBr(r.day),
          time(r.startedAt),
          time(r.endedAt),
          r.driver.name,
          r.driver.matricula ?? '',
          r.kind === 'IDA' ? 'Ida' : 'Volta',
          csvSafe(r.routeLabel),
          String(r.startKm),
          r.endKm == null ? '' : String(r.endKm),
          r.kmDriven == null ? '' : String(r.kmDriven),
          r.status === 'DONE' ? 'Concluído' : 'Em andamento',
        ]);
      }
    }
  }
  return [
    ['Frente de trabalho', 'Contrato', 'Placa', 'Prefixo', 'Data', 'Saída', 'Chegada', 'Motorista', 'Matrícula', 'Trecho', 'Rota', 'Km inicial', 'Km final', 'Km rodado', 'Situação'],
    ...rows,
  ];
}
