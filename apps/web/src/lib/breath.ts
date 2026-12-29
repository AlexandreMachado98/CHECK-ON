import api from './api';
import { matchesSearch } from './search';

/** Bafômetro no portal: tipos da API, textos e contas dos relatórios. */
export type BreathStatus = 'APROVADO' | 'ACIMA' | 'NAO_REALIZADO';
export type BreathState = 'OK' | 'BLOQUEADO' | 'PENDENTE';
export type BreathDecision = 'LIBERADO' | 'AFASTADO';
export interface BreathPerson { id: string; name: string; matricula: string | null }
export interface BreathSettingsInfo { enabled: boolean; limitMgL: number; validHours: number; blockRoute: boolean }

export interface BreathTest {
  id: string;
  status: BreathStatus;
  resultMgL: number | null;
  limitMgL: number;
  testNumber: string | null;
  reason: string | null;
  note: string | null;
  day: string;
  testedAt: string;
  receivedAt: string;
  driver: BreathPerson;
  contracts: string[];
  device: { id: string; label: string } | null;
  calibrationExpired: boolean;
  hasPhoto: boolean;
  hasSignature: boolean;
  decision: BreathDecision | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  originalResult: number | null;
  editedByName: string | null;
  editedAt: string | null;
  editNote: string | null;
}
/** Saída para rota sem o motorista estar liberado pelo bafômetro. */
export interface BreathDeparture { id: string; day: string; startedAt: string; state: 'BLOQUEADO' | 'PENDENTE'; driver: BreathPerson; contracts: string[]; vehicle: { plate: string; prefix: string | null } }
export interface BreathReport { settings: BreathSettingsInfo; maxRows: number; truncated: boolean; tests: BreathTest[]; departures: BreathDeparture[] }
export interface BreathToday { settings: BreathSettingsInfo; day: string; items: { driver: BreathPerson; shiftStart: string | null; departedAt: string | null; state: BreathState; last: BreathTest | null }[] }
export interface BreathDevice { id: string; brand: string; model: string | null; serialNumber: string; label: string; calibrationExpiresAt: string | null; isActive: boolean }

export const STATUS_LABEL: Record<BreathStatus, string> = { APROVADO: 'Aprovado', ACIMA: 'Acima do limite', NAO_REALIZADO: 'Não realizado' };
export const REASON_LABEL: Record<string, string> = { RECUSA: 'Recusa do motorista', APARELHO: 'Aparelho com defeito ou indisponível', OUTRO: 'Outro motivo' };
export const DECISION_LABEL: Record<BreathDecision, string> = { LIBERADO: 'Liberado', AFASTADO: 'Afastado' };

export const needsDecision = (t: BreathTest) => t.status !== 'APROVADO' && !t.decision;
/** Vira ocorrência no relatório: acima do limite, não realizado, corrigido ou aparelho com calibração vencida. */
export const isOccurrence = (t: BreathTest) => t.status !== 'APROVADO' || t.originalResult != null || t.calibrationExpired;
export const mgL = (n: number) => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} mg/L`;
export const resultText = (t: BreathTest) => (t.resultMgL != null ? mgL(t.resultMgL) : REASON_LABEL[t.reason ?? ''] ?? 'Não realizado');
export const departureText = (d: BreathDeparture) => (d.state === 'BLOQUEADO' ? 'Saiu para rota sem liberação do bafômetro' : 'Saiu para rota sem teste válido');

export type CalibrationState = 'OK' | 'BREVE' | 'VENCIDA' | 'SEM_DATA';
/** Calibração: vencida, vence em até 30 dias, em dia ou sem data cadastrada. */
export function calibrationState(expiresAt: string | null, today: string): CalibrationState {
  if (!expiresAt) return 'SEM_DATA';
  if (expiresAt < today) return 'VENCIDA';
  return Date.parse(expiresAt) - Date.parse(today) <= 30 * 86_400_000 ? 'BREVE' : 'OK';
}
export const CALIBRATION_LABEL: Record<CalibrationState, string> = { OK: 'Em dia', BREVE: 'Vence em breve', VENCIDA: 'Vencida', SEM_DATA: 'Sem data cadastrada' };

export const count = (tests: BreathTest[], status: BreathStatus) => tests.filter((t) => t.status === status).length;

export interface DriverTotals { driver: BreathPerson; contracts: string; total: number; approved: number; over: number; missed: number; max: number | null; pending: number; departures: number; last: string | null }
export function byDriver(tests: BreathTest[], departures: BreathDeparture[]): DriverTotals[] {
  const map = new Map<string, DriverTotals>();
  const of = (driver: BreathPerson) => {
    const row = map.get(driver.id) ?? { driver, contracts: '', total: 0, approved: 0, over: 0, missed: 0, max: null, pending: 0, departures: 0, last: null };
    map.set(driver.id, row);
    return row;
  };
  for (const t of tests) {
    const row = of(t.driver);
    row.contracts = t.contracts.join(', ');
    row.total++;
    if (t.status === 'APROVADO') row.approved++;
    else if (t.status === 'ACIMA') row.over++;
    else row.missed++;
    if (t.resultMgL != null) row.max = Math.max(row.max ?? 0, t.resultMgL);
    if (needsDecision(t)) row.pending++;
    if (!row.last || t.testedAt > row.last) row.last = t.testedAt;
  }
  for (const d of departures) {
    const row = of(d.driver);
    row.departures++;
    row.contracts ||= d.contracts.join(', ');
  }
  return [...map.values()].sort((a, b) => b.over - a.over || b.missed - a.missed || b.departures - a.departures || a.driver.name.localeCompare(b.driver.name));
}

export interface BreathFilters { search: string; status: string; contract: string; device: string }
export function filterReport(report: BreathReport, f: BreathFilters) {
  const tests = report.tests.filter((t) =>
    (!f.status || (f.status === 'DECIDIR' ? needsDecision(t) : t.status === f.status)) &&
    (!f.contract || t.contracts.includes(f.contract)) &&
    (!f.device || t.device?.id === f.device) &&
    matchesSearch(f.search, t.driver.name, t.driver.matricula, t.testNumber, t.device?.label));
  // Saída sem teste não tem situação nem aparelho: com esses filtros, ela fica de fora.
  const departures = f.status || f.device ? [] : report.departures.filter((d) => (!f.contract || d.contracts.includes(f.contract)) && matchesSearch(f.search, d.driver.name, d.driver.matricula, d.vehicle.plate));
  return { tests, departures };
}

/** Foto ou assinatura do teste. Só sai da API com login: vem pelo mesmo acesso do portal, nunca por endereço público. */
export async function breathImage(id: string, kind: 'photo' | 'signature'): Promise<string> {
  const { data } = await api.get<Blob>(`/breath-tests/${id}/${kind}`, { responseType: 'blob' });
  return URL.createObjectURL(data);
}
