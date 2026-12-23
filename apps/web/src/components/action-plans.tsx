'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Peças comuns às telas de planos de ação (Materialidade ESG e Censo). */

export type PlanTab = 'planos' | 'sugestoes' | 'descartadas';
type PlanLike = { status: string; priority: string; owner: string | null; dueDate: string | null };

export const PRIORITY_BADGE: Record<string, { label: string; badge: string }> = {
  ALTA: { label: 'Prioridade alta', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  MEDIA: { label: 'Prioridade média', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  BAIXA: { label: 'Prioridade baixa', badge: 'bg-slate-50 text-slate-600 border-slate-200' },
};

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Plano em execução (não é sugestão, nem descartado, nem concluído). */
export const isOpen = (p: PlanLike, sug: string, out: string) => ![sug, out, 'CONCLUIDO'].includes(p.status);
export const isLate = (p: PlanLike, sug: string, out: string, today = todayIso()) => isOpen(p, sug, out) && !!p.dueDate && p.dueDate.slice(0, 10) < today;

/** Ordem de trabalho: atrasados, depois em aberto por prioridade e prazo; concluídos no fim. */
export function sortPlans<T extends PlanLike>(list: T[], sug: string, out: string): T[] {
  const pri: Record<string, number> = { ALTA: 0, MEDIA: 1, BAIXA: 2 };
  const today = todayIso();
  const rank = (p: T) => (isLate(p, sug, out, today) ? 0 : p.status === 'CONCLUIDO' ? 2 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || (pri[a.priority] ?? 1) - (pri[b.priority] ?? 1) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
}

export function tabOf(status: string, sug: string, out: string): PlanTab {
  return status === sug ? 'sugestoes' : status === out ? 'descartadas' : 'planos';
}

export function PlanTabs({ tab, onTab, counts, outLabel = 'Descartadas', extra }: {
  tab: PlanTab; onTab: (t: PlanTab) => void; counts: Record<PlanTab, number>; outLabel?: string; extra?: React.ReactNode;
}) {
  const items: [PlanTab, string][] = [['planos', 'Planos'], ['sugestoes', 'Sugestões'], ['descartadas', outLabel]];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="Filtrar planos">
      {items.map(([k, l]) => (
        <Button key={k} role="tab" aria-selected={tab === k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => onTab(k)}>
          {l} ({counts[k]}){k === 'sugestoes' && counts.sugestoes > 0 && tab !== k && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-violet-500" aria-hidden />}
        </Button>
      ))}
      {extra && <div className="ml-auto flex flex-wrap gap-2">{extra}</div>}
    </div>
  );
}

/** Resumo do que pede atenção nos planos em execução. */
export function PlanSummary<T extends PlanLike>({ plans, sug, out }: { plans: T[]; sug: string; out: string }) {
  const today = todayIso();
  const active = plans.filter((p) => isOpen(p, sug, out));
  const done = plans.filter((p) => p.status === 'CONCLUIDO').length;
  const late = active.filter((p) => isLate(p, sug, out, today)).length;
  const noOwner = active.filter((p) => !p.owner?.trim()).length;
  const noDue = active.filter((p) => !p.dueDate).length;
  if (!active.length && !done) return null;
  const tile = (n: number, label: string, warn = false) => (
    <div className={`rounded-md border px-2 py-1.5 sm:px-3 sm:py-2 ${warn && n ? 'border-rose-200 bg-rose-50 text-rose-800' : 'bg-white text-slate-700'}`}>
      <p className="text-base font-semibold leading-none sm:text-lg">{n}</p>
      <p className="mt-1 text-[11px] leading-tight sm:text-xs">{label}</p>
    </div>
  );
  return (
    <div className="mb-3 grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:gap-2">
      {tile(active.length, 'Em execução')}
      {tile(late, 'Atrasados', true)}
      {tile(noOwner, 'Sem responsável', true)}
      {tile(noDue, 'Sem prazo', true)}
      {tile(done, 'Concluídos')}
    </div>
  );
}

export function LateTag() {
  return <span className="inline-flex items-center gap-0.5 font-semibold text-rose-700"><AlertTriangle className="h-3 w-3" aria-hidden />atrasado</span>;
}
