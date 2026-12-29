import { dayBr } from './electromechanical';
import type { RouteRow } from './routes';

/** Contas do controle de km (planilha completa): por veículo, por dia e o que o gestor precisa conferir. */

export interface VehicleControl {
  vehicleId: string;
  plate: string;
  prefix: string | null;
  /** Menor km de partida e maior km conhecido no período. */
  firstKm: number;
  lastKm: number;
  /** Km dos trechos encerrados, em todas as frentes. */
  routeKm: number;
  /** Km que o hodômetro andou entre uma chegada e a saída seguinte, sem rota lançada. */
  missingKm: number;
  /** Km dos trechos que passaram nos filtros da tela. */
  filteredKm: number;
  trips: number;
  days: number;
  fronts: { name: string; km: number }[];
}

export type CheckReason = 'Km sem registro' | 'Km menor que o anterior' | 'Rota em andamento' | 'Sem frente' | 'Sem checklist' | 'Km corrigido';
export interface CheckItem { reason: CheckReason; row: RouteRow; detail: string }

const num = (value: number) => value.toLocaleString('pt-BR');
export const sumKm = (rows: RouteRow[]) => rows.reduce((total, r) => total + (r.kmDriven ?? 0), 0);
export const countBy = (rows: RouteRow[], key: (r: RouteRow) => string) => new Set(rows.map(key)).size;

export function groupRows(rows: RouteRow[], key: (r: RouteRow) => string): Map<string, RouteRow[]> {
  const groups = new Map<string, RouteRow[]>();
  for (const row of rows) {
    const list = groups.get(key(row));
    if (list) list.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

/**
 * `shown` são os trechos filtrados na tela; `all`, todos do período. O hodômetro é conferido sempre com `all`:
 * só com os filtrados, o km rodado em outra frente pareceria km sem registro.
 */
export function kmControl(shown: RouteRow[], all: RouteRow[]): { vehicles: VehicleControl[]; checks: CheckItem[] } {
  const shownIds = new Set(shown.map((r) => r.id));
  const shownByVehicle = groupRows(shown, (r) => r.vehicle.id);
  const checks: CheckItem[] = [];
  const noChecklist = new Set<string>();
  const vehicles: VehicleControl[] = [];

  for (const [vehicleId, list] of groupRows(all, (r) => r.vehicle.id)) {
    const filtered = shownByVehicle.get(vehicleId);
    if (!filtered) continue;
    const rows = [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.startKm - b.startKm);
    let last: number | null = null;
    let missingKm = 0;
    for (const row of rows) {
      const visible = shownIds.has(row.id);
      const add = (reason: CheckReason, detail: string) => { if (visible) checks.push({ reason, row, detail }); };
      if (last != null && row.startKm > last) {
        missingKm += row.startKm - last;
        add('Km sem registro', `${num(row.startKm - last)} km entre o último km registrado (${num(last)}) e esta saída (${num(row.startKm)})`);
      } else if (last != null && row.startKm < last) {
        add('Km menor que o anterior', `Saída com ${num(row.startKm)}, mas o veículo já tinha ${num(last)} registrado`);
      }
      last = Math.max(last ?? 0, row.startKm, row.endKm ?? 0);
      if (row.status === 'OPEN') add('Rota em andamento', 'Sem km de chegada: ainda não entra na soma');
      if (!row.workFront) add('Sem frente', 'A rota foi registrada sem frente de trabalho');
      if (row.editedAt) add('Km corrigido', [`Corrigido por ${row.editedByName || 'gestor'}`, row.editNote].filter(Boolean).join(': '));
      // Um aviso por motorista, veículo e dia, como o cartão "Dias sem checklist" da tela.
      const key = `${row.driver.id}|${row.vehicle.id}|${row.day}`;
      if (visible && !row.checklist.done && !noChecklist.has(key)) {
        noChecklist.add(key);
        add('Sem checklist', `Sem checklist do veículo por este motorista em ${dayBr(row.day)}`);
      }
    }
    vehicles.push({
      vehicleId,
      plate: rows[0].vehicle.plate,
      prefix: rows[0].vehicle.prefix,
      firstKm: Math.min(...rows.map((r) => r.startKm)),
      lastKm: last ?? 0,
      routeKm: sumKm(rows),
      missingKm,
      filteredKm: sumKm(filtered),
      trips: countBy(rows, (r) => r.tripId),
      days: countBy(rows, (r) => r.day),
      fronts: [...groupRows(rows, (r) => r.workFront?.id ?? '-').values()]
        .map((l) => ({ name: l[0].workFront?.name ?? 'Sem frente de trabalho', km: sumKm(l) }))
        .sort((a, b) => b.km - a.km),
    });
  }
  return {
    vehicles: vehicles.sort((a, b) => b.routeKm - a.routeKm || a.plate.localeCompare(b.plate)),
    checks: checks.sort((a, b) => a.reason.localeCompare(b.reason) || a.row.startedAt.localeCompare(b.row.startedAt)),
  };
}

const MAX_DAY_COLUMNS = 62;

/** Colunas do quadro de km: um dia por coluna; em períodos longos, um mês. */
export function kmPeriods(rows: RouteRow[]): { unit: 'dia' | 'mês'; columns: { key: string; label: string }[]; keyOf: (day: string) => string } {
  const days = rows.map((r) => r.day).sort();
  const columns: { key: string; label: string }[] = [];
  if (!days.length) return { unit: 'dia', columns, keyOf: (day) => day };
  const at = new Date(`${days[0]}T12:00:00Z`);
  const end = new Date(`${days[days.length - 1]}T12:00:00Z`);
  if ((end.getTime() - at.getTime()) / 86_400_000 < MAX_DAY_COLUMNS) {
    for (; at <= end; at.setUTCDate(at.getUTCDate() + 1)) {
      const key = at.toISOString().slice(0, 10);
      columns.push({ key, label: dayBr(key).slice(0, 5) });
    }
    return { unit: 'dia', columns, keyOf: (day) => day };
  }
  for (at.setUTCDate(1); at <= end; at.setUTCMonth(at.getUTCMonth() + 1)) {
    const key = at.toISOString().slice(0, 7);
    columns.push({ key, label: `${key.slice(5)}/${key.slice(0, 4)}` });
  }
  return { unit: 'mês', columns, keyOf: (day) => day.slice(0, 7) };
}
