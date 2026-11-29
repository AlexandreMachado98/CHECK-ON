import type { EmState, EmStatus, Vehicle } from './types';

/** "10/03/2027" a partir de AAAA-MM-DD (sem passar pelo fuso). */
export function dayBr(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const EM_STATE: Record<EmState, { label: string; badge: string }> = {
  VENCIDA: { label: 'Vencida', badge: 'border-rose-200 bg-rose-50 text-rose-800' },
  LIBERADA: { label: 'Liberada provisoriamente', badge: 'border-amber-200 bg-amber-50 text-amber-900' },
  VENCE_EM_BREVE: { label: 'Vence em breve', badge: 'border-amber-200 bg-amber-50 text-amber-900' },
  EM_DIA: { label: 'Em dia', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  SEM_REGISTRO: { label: 'Sem registro', badge: 'border-slate-200 bg-white text-slate-600' },
};

/** Texto curto do selo: "Eletromec. vencida", "Vence em 8 dias", "Válida até 10/03/2027". */
export function emShortText(em: EmStatus): string {
  switch (em.state) {
    case 'VENCIDA': return `Eletromecânica vencida em ${dayBr(em.expiresAt)}`;
    case 'LIBERADA': return `Liberado até ${dayBr(em.releasedUntil)} (eletromec. vencida)`;
    case 'VENCE_EM_BREVE': return em.daysLeft === 0 ? 'Eletromecânica vence hoje' : `Eletromecânica vence em ${em.daysLeft} ${em.daysLeft === 1 ? 'dia' : 'dias'}`;
    case 'EM_DIA': return `Eletromecânica até ${dayBr(em.expiresAt)}`;
    default: return 'Sem eletromecânica registrada';
  }
}

/** AAAA-MM-DD de hoje no navegador e somas de dias/meses (datas do laudo, sem hora). */
export function localIsoToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, d));
  // 31/01 + 1 mês: fica no último dia de fevereiro, não em março.
  if (date.getUTCDate() !== d) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
export function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Linhas da planilha de laudos (cabeçalho + um veículo por linha), dos que vencem primeiro
 * para os que vencem depois; sem laudo registrado vão por último.
 */
export function emExportRows(vehicles: Vehicle[]): string[][] {
  const withEm = vehicles.map((v) => ({ v, em: v.electromechanical ?? ({ state: 'SEM_REGISTRO', expiresAt: null, daysLeft: null, releasedUntil: null } as EmStatus) }));
  withEm.sort((a, b) => {
    if (!a.em.expiresAt && !b.em.expiresAt) return a.v.plate.localeCompare(b.v.plate);
    if (!a.em.expiresAt) return 1;
    if (!b.em.expiresAt) return -1;
    return a.em.expiresAt.localeCompare(b.em.expiresAt) || a.v.plate.localeCompare(b.v.plate);
  });
  return [
    ['Placa', 'Prefixo', 'Frota', 'Situação', 'Validade do laudo', 'Dias restantes', 'Liberado até'],
    ...withEm.map(({ v, em }) => [
      v.plate,
      v.prefix ?? '',
      v.fleet?.name ?? '',
      EM_STATE[em.state].label,
      dayBr(em.expiresAt),
      // Laudo vencido (inclusive o liberado provisoriamente) fica em branco, em vez de um número negativo.
      em.daysLeft === null || em.daysLeft < 0 ? '' : String(em.daysLeft),
      dayBr(em.releasedUntil),
    ]),
  ];
}
