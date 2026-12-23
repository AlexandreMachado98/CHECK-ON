'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Users2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import type { Census } from '@/lib/census';
import { ErrorBanner } from '@/components/page-states';
import { CensusOverview } from './overview';
import { CensusSurveys } from './surveys';
import { CensusIndicators } from './indicators';
import { CensusHistoryTab } from './history';
import { CensusReports } from './reports';
import { CensusActions } from './actions';

const TABS = [
  { id: 'visao', label: 'Visão geral' },
  { id: 'questionarios', label: 'Questionários' },
  { id: 'indicadores', label: 'Indicadores e resultados' },
  { id: 'historico', label: 'Histórico de aplicações' },
  { id: 'relatorios', label: 'Relatórios e evidências' },
  { id: 'planos', label: 'Planos de ação' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export type CensusTabProps = {
  censuses: Census[];
  /** Aplicação escolhida nos filtros (a mais recente publicada/encerrada, se não houver escolha). */
  selected: Census | null;
  year: number | null;
  unit: string;
  reload: () => Promise<void>;
  go: (next: { aba?: string; censo?: string; ano?: string }) => void;
};

/**
 * Censo de Diversidade e Inclusão: anônimo e voluntário, integrado ao ESG. Resultados só consolidados, com grupos
 * pequenos ocultos. Gestor e administrador da empresa; dados só da própria empresa.
 */
export default function CensusPage() {
  return (
    <Suspense fallback={null}>
      <CensusPageContent />
    </Suspense>
  );
}

function CensusPageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('aba'))?.id ?? 'visao') as TabId;
  const year = Number(params.get('ano')) || null;
  const unit = params.get('unidade') ?? '';
  const [all, setAll] = useState<Census[] | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(() => api.get<Census[]>('/censo/censuses')
    .then((r) => { setAll(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar o censo.'))), []);
  useEffect(() => { void reload(); }, [reload]);

  const go = (next: { aba?: string; censo?: string; ano?: string; unidade?: string }) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) { if (v) q.set(k, v); else q.delete(k); }
    router.replace(`/dashboard/censo?${q.toString()}`, { scroll: false });
  };

  const censuses = (all ?? []).filter((c) => (!year || c.referenceYear === year) && (!unit || (c.unitName ?? '') === unit));
  const applied = censuses.filter((c) => c.status !== 'DRAFT');
  const selected = censuses.find((c) => c.id === params.get('censo')) ?? applied[0] ?? null;
  const years = [...new Set((all ?? []).map((c) => c.referenceYear))].sort((a, b) => b - a);
  const units = [...new Set((all ?? []).map((c) => c.unitName).filter((u): u is string => !!u))].sort();

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            <Users2 className="h-6 w-6 text-emerald-600" aria-hidden="true" /> Censo de Diversidade e Inclusão
          </h1>
          <p className="mt-1 text-sm text-slate-600">Voluntário e anônimo. Resultados só consolidados; grupos com menos de 5 pessoas ficam ocultos.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <label className="flex items-center gap-1.5">Ano
            <select className="h-9 rounded-md border border-slate-300 bg-white px-2" value={year ?? ''} onChange={(e) => go({ ano: e.target.value, censo: '' })}>
              <option value="">Todos</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">Unidade
            <select className="h-9 rounded-md border border-slate-300 bg-white px-2" value={unit} onChange={(e) => go({ unidade: e.target.value, censo: '' })}>
              <option value="">Todas</option>
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">Aplicação
            <select className="h-9 max-w-[16rem] rounded-md border border-slate-300 bg-white px-2" value={selected?.id ?? ''} onChange={(e) => go({ censo: e.target.value })}>
              {!censuses.length && <option value="">—</option>}
              {censuses.map((c) => <option key={c.id} value={c.id}>{c.referenceYear} · {c.title}</option>)}
            </select>
          </label>
        </div>
      </div>
      <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="Seções do censo">
        {TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => go({ aba: t.id })} aria-current={tab === t.id ? 'page' : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${tab === t.id ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
            {t.label}
          </button>
        ))}
      </nav>
      {error && <ErrorBanner message={error} onRetry={() => void reload()} />}
      {!all && !error && <p className="text-sm text-slate-500">Carregando…</p>}
      {all && (() => {
        const props: CensusTabProps = { censuses, selected, year, unit, reload, go };
        return (
          <>
            {tab === 'visao' && <CensusOverview {...props} />}
            {tab === 'questionarios' && <CensusSurveys {...props} />}
            {tab === 'indicadores' && <CensusIndicators {...props} />}
            {tab === 'historico' && <CensusHistoryTab {...props} />}
            {tab === 'relatorios' && <CensusReports {...props} />}
            {tab === 'planos' && <CensusActions {...props} />}
          </>
        );
      })()}
    </div>
  );
}
