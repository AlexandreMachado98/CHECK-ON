'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Leaf } from 'lucide-react';
import api from '@/lib/api';
import { thisYear } from '@/lib/esg';
import { EsgOverview } from './overview';
import { EsgMatrix } from './matrix';
import { EsgSurveys } from './surveys';
import { EsgGroups } from './groups';
import { EsgResponses } from './responses';
import { EsgResultsTab } from './results';
import { EsgEvidence } from './evidence';
import { EsgActions } from './actions';

const TABS = [
  { id: 'visao', label: 'Visão geral' },
  { id: 'matriz', label: 'Matriz de materialidade' },
  { id: 'questionarios', label: 'Questionários' },
  { id: 'partes', label: 'Partes interessadas' },
  { id: 'respostas', label: 'Respostas recebidas' },
  { id: 'indicadores', label: 'Indicadores e resultados' },
  { id: 'relatorios', label: 'Relatórios e evidências' },
  { id: 'planos', label: 'Planos de ação' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/**
 * Materialidade ESG (dupla materialidade): temas, públicos, questionários por link, respostas, resultados,
 * evidências para auditoria e planos de ação. Gestor e administrador; dados só da própria empresa.
 */
// useSearchParams (aba e ano na URL) precisa de Suspense na página pré-renderizada.
export default function EsgPage() {
  return (
    <Suspense fallback={null}>
      <EsgPageContent />
    </Suspense>
  );
}

function EsgPageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('aba'))?.id ?? 'visao') as TabId;
  const year = Number(params.get('ano')) || thisYear();
  const [years, setYears] = useState<number[]>([]);

  useEffect(() => {
    let alive = true;
    api.get<number[]>('/esg/years').then((res) => { if (alive) setYears(res.data); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const go = (next: { aba?: string; ano?: number }) => {
    const q = new URLSearchParams(params.toString());
    if (next.aba) q.set('aba', next.aba);
    if (next.ano) q.set('ano', String(next.ano));
    router.replace(`/dashboard/esg?${q.toString()}`, { scroll: false });
  };
  const yearOptions = [...new Set([thisYear() + 1, thisYear(), thisYear() - 1, ...years, year])].sort((a, b) => b - a);

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            <Leaf className="h-6 w-6 text-emerald-600" aria-hidden="true" /> Materialidade ESG — {year}
          </h1>
          <p className="mt-1 text-sm text-slate-600">Dupla materialidade: impacto nas pessoas e no meio ambiente, e relevância financeira para a empresa.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Ano de referência
          <select className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={year} onChange={(e) => go({ ano: Number(e.target.value) })}>
            {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="Seções da materialidade">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => go({ aba: t.id })}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${tab === t.id ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'visao' && <EsgOverview year={year} onTab={(aba) => go({ aba })} />}
      {tab === 'matriz' && <EsgMatrix year={year} />}
      {tab === 'questionarios' && <EsgSurveys year={year} />}
      {tab === 'partes' && <EsgGroups year={year} />}
      {tab === 'respostas' && <EsgResponses year={year} />}
      {tab === 'indicadores' && <EsgResultsTab year={year} />}
      {tab === 'relatorios' && <EsgEvidence year={year} />}
      {tab === 'planos' && <EsgActions year={year} />}
    </div>
  );
}
