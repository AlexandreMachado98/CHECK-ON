'use client';

import type { ReactNode } from 'react';

/**
 * Peças do tema "Centro de Operações": cabeçalho de página, faixa de indicadores e filtro segmentado.
 * Usadas nas telas do portal para manter o mesmo desenho (números grandes, barra de proporção, filtros em abas).
 */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 sm:justify-end">{actions}</div>}
    </div>
  );
}

export type KpiTone = 'ok' | 'warn' | 'bad' | 'neutral';
const TONE: Record<KpiTone, { text: string; bar: string }> = {
  ok: { text: 'text-emerald-700', bar: 'bg-emerald-500' },
  warn: { text: 'text-amber-700', bar: 'bg-amber-500' },
  bad: { text: 'text-rose-700', bar: 'bg-rose-500' },
  neutral: { text: 'text-slate-900', bar: 'bg-slate-400' },
};

export interface Kpi {
  key: string;
  label: string;
  /** Número principal ("—" enquanto carrega). */
  value: ReactNode;
  /** Texto ao lado do número (ex.: "de 8", "vencendo ou vencida"). */
  sub?: ReactNode;
  tone?: KpiTone;
  /** Proporção de 0 a 1 para a barra fina embaixo; sem valor, a barra fica vazia. */
  ratio?: number | null;
  active?: boolean;
  onClick?: () => void;
  title?: string;
}

/** Faixa única de indicadores (no celular vira grade de 2 colunas). Itens com onClick funcionam como filtro. */
export function KpiStrip({ items }: { items: Kpi[] }) {
  return (
    <div className="mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white sm:flex">
      {items.map((k, i) => {
        const tone = TONE[k.tone ?? 'neutral'];
        const body = (
          <>
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">{k.label}</span>
            <span className={`mt-1 flex items-baseline gap-2 text-[26px] font-bold leading-tight tabular-nums ${tone.text}`}>
              {k.value}
              {k.sub && <span className="truncate text-xs font-medium text-slate-500">{k.sub}</span>}
            </span>
            <span className="mt-2.5 block h-1 overflow-hidden rounded-full bg-slate-100">
              <span className={`block h-full rounded-full ${tone.bar}`} style={{ width: `${Math.round(Math.min(1, Math.max(0, k.ratio ?? 0)) * 100)}%` }} />
            </span>
          </>
        );
        const cls = `min-w-0 flex-1 px-4 py-3.5 text-left sm:px-5 ${i ? 'sm:border-l' : ''} ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t sm:border-t-0' : ''} border-slate-100`;
        return k.onClick ? (
          <button key={k.key} type="button" onClick={k.onClick} aria-pressed={!!k.active} title={k.title}
            className={`${cls} transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal-500 ${k.active ? 'bg-slate-50 shadow-[inset_0_-2px_0_rgb(var(--c-slate-900))]' : ''}`}>
            {body}
          </button>
        ) : (
          <div key={k.key} className={cls} title={k.title}>{body}</div>
        );
      })}
    </div>
  );
}

/** Filtro em abas encostadas (ex.: Todos 8 · Liberados 6 · Bloqueados 2). */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="tab" aria-selected={on} onClick={() => onChange(o.value)}
            className={`whitespace-nowrap px-3 py-1.5 text-[13px] font-semibold transition-colors ${i ? 'border-l border-slate-200' : ''} ${on ? 'bg-rail-950 text-white dark:bg-slate-900 dark:text-slate-50' : 'text-slate-600 hover:bg-slate-50'}`}>
            {o.label}{o.count != null && <span className={`ml-1.5 tabular-nums ${on ? 'opacity-80' : 'text-slate-400'}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Cor da barra à esquerda da linha da tabela, pela situação. */
export const ROW_EDGE: Record<'ok' | 'warn' | 'bad' | 'none', string> = {
  ok: 'shadow-[inset_3px_0_0_rgb(var(--c-emerald-500))]',
  warn: 'shadow-[inset_3px_0_0_rgb(var(--c-amber-500))]',
  bad: 'shadow-[inset_3px_0_0_rgb(var(--c-rose-500))]',
  none: '',
};
