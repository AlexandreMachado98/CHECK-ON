'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorBanner } from '@/components/page-states';
import { PILLAR_COLORS, STATUS_BADGES, STATUS_LABELS, score, type EsgResults, type Pillar, type TopicResult } from '@/lib/esg';
import { MatrixChart, TopicDetail } from './matrix';

interface Overview {
  totals: { topics: number; surveys: number; published: number; responses: number; groupsConsulted: number; material: number; pending: number };
  participation: { group: string; responses: number }[];
  topTopics: TopicResult[];
  critical: TopicResult[];
  pendingTopics: { id: string; code: string; name: string }[];
  pillars: { pillar: Pillar; label: string; topics: number; material: number; impact: number | null; financial: number | null }[];
  coverage: { groupId: string; name: string; active: boolean; topics: number }[];
  comparison: { code: string; name: string; impactNow: number | null; impactBefore: number | null; financialNow: number | null; financialBefore: number | null }[];
  uncoveredTopics: { id: string; code: string; name: string }[];
  groupComparison: { group: string; respondents: number; impact: number | null; financial: number | null; valid: number; naPct: number | null }[];
  ranking: { rank: number; id: string; code: string; name: string; impact: number | null; financial: number | null; status: string }[];
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card className="shadow-sm"><CardContent className="p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </CardContent></Card>
  );
}

/** Visão geral do ano: números reais do sistema (sem dado ilustrativo). */
export function EsgOverview({ year, onTab }: { year: number; onTab: (aba: string) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [results, setResults] = useState<EsgResults | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([api.get<Overview>('/esg/overview', { params: { year } }), api.get<EsgResults>('/esg/results', { params: { year } })])
      .then(([o, r]) => { if (alive) { setData(o.data); setResults(r.data); setError(''); } })
      .catch((e) => { if (alive) setError(apiErrorMessage(e, 'Não foi possível carregar a visão geral.')); });
    return () => { alive = false; };
  }, [year]);

  if (error) return <ErrorBanner message={error} />;
  if (!data || !results) return <p className="text-sm text-slate-500">Carregando…</p>;
  const t = data.totals;
  const maxPart = Math.max(1, ...data.participation.map((p) => p.responses));

  return (
    <div className="space-y-6">
      {!t.topics && (
        <Card className="border-amber-200 bg-amber-50 shadow-sm"><CardContent className="p-4 text-sm text-amber-900">
          Nenhum tema cadastrado para {year}. Comece importando a matriz de materialidade da empresa em{' '}
          <button type="button" className="font-semibold underline" onClick={() => onTab('matriz')}>Matriz de materialidade</button>.
        </CardContent></Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Temas cadastrados" value={t.topics} />
        <Stat label="Respostas recebidas" value={t.responses} hint={`${t.published} de ${t.surveys} questionários publicados`} />
        <Stat label="Grupos consultados" value={t.groupsConsulted} />
        <Stat label="Temas prioritários" value={t.material} hint={`${t.pending} pendentes de avaliação`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="shadow-sm lg:col-span-3">
          <CardHeader className="border-b"><CardTitle className="text-base">Matriz de dupla materialidade</CardTitle></CardHeader>
          <CardContent className="pt-4">
            {results.topics.some((x) => !x.impact.insufficient && !x.financial.insufficient)
              ? <MatrixChart topics={results.topics} limit={results.settings.materialityLimit} onSelect={(x) => setSelected(x.id)} selectedId={selected} />
              : <p className="text-sm text-slate-500">Sem avaliações suficientes ainda. A matriz é montada com as respostas reais dos questionários.</p>}
          </CardContent>
        </Card>
        <Card className="shadow-sm lg:col-span-2">
          <CardHeader className="border-b"><CardTitle className="text-base">Participação por público</CardTitle></CardHeader>
          <CardContent className="space-y-3 pt-4">
            {!data.participation.length && <p className="text-sm text-slate-500">Nenhuma resposta recebida em {year}.</p>}
            {data.participation.map((p) => (
              <div key={p.group}>
                <div className="flex justify-between text-sm"><span className="text-slate-800">{p.group}</span><span className="tabular-nums text-slate-600">{p.responses} respostas</span></div>
                <div className="mt-1 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-emerald-600" style={{ width: `${(p.responses / maxPart) * 100}%` }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Temas mais relevantes</CardTitle></CardHeader>
          <CardContent className="p-0">
            {!data.topTopics.length ? <p className="px-4 py-6 text-sm text-slate-500">Sem temas com dados suficientes.</p> : (
              <ul className="divide-y text-sm">
                {data.topTopics.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-2">
                    <span className="min-w-0"><span className="font-mono text-xs text-slate-500">{x.code}</span> <span className="text-slate-900">{x.name}</span></span>
                    <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-slate-700">I {score(x.impact.average)} · F {score(x.financial.average)}<span className={`rounded-md border px-1.5 py-0.5 ${STATUS_BADGES[x.status]}`}>{STATUS_LABELS[x.status]}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Resultados por dimensão ESG</CardTitle></CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Pilar</th><th className="px-4 py-2">Temas</th><th className="px-4 py-2">Materiais</th><th className="px-4 py-2">Média impacto</th><th className="px-4 py-2">Média financeira</th></tr></thead>
              <tbody className="divide-y">
                {data.pillars.map((p) => (
                  <tr key={p.pillar}><td className="px-4 py-2"><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PILLAR_COLORS[p.pillar].dot }} />{p.label}</td><td className="px-4 py-2 tabular-nums">{p.topics}</td><td className="px-4 py-2 tabular-nums">{p.material}</td><td className="px-4 py-2 tabular-nums">{score(p.impact)}</td><td className="px-4 py-2 tabular-nums">{score(p.financial)}</td></tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Temas críticos</CardTitle></CardHeader>
          <CardContent className="pt-3 text-sm">
            {!data.critical.length ? <p className="text-slate-500">Nenhum tema na faixa crítica.</p> : data.critical.map((x) => <p key={x.id}><span className="font-mono text-xs text-slate-500">{x.code}</span> {x.name}</p>)}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Pendentes de avaliação ({data.pendingTopics.length})</CardTitle></CardHeader>
          <CardContent className="max-h-60 overflow-y-auto pt-3 text-sm">
            {!data.pendingTopics.length ? <p className="text-slate-500">Todos os temas têm dados suficientes.</p> : data.pendingTopics.map((x) => <p key={x.id}><span className="font-mono text-xs text-slate-500">{x.code}</span> {x.name}</p>)}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Cobertura dos temas por público</CardTitle></CardHeader>
          <CardContent className="pt-3 text-sm">
            {data.coverage.map((c) => <p key={c.groupId} className={c.active ? '' : 'text-slate-400'}>{c.name}: <span className="tabular-nums">{c.topics}</span> tema(s) em questionários{c.active ? '' : ' (inativo)'}</p>)}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Comparativo entre públicos</CardTitle></CardHeader>
          <CardContent className="p-0">
            {!data.groupComparison.length ? <p className="px-4 py-6 text-sm text-slate-500">Sem respostas em {year}.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Público</th><th className="px-4 py-2">Participantes</th><th className="px-4 py-2">Impacto</th><th className="px-4 py-2">Financeira</th><th className="px-4 py-2">NA</th></tr></thead>
                <tbody className="divide-y">{data.groupComparison.map((g) => (
                  <tr key={g.group}><td className="px-4 py-2">{g.group}</td><td className="px-4 py-2 tabular-nums">{g.respondents}</td><td className="px-4 py-2 tabular-nums">{score(g.impact)}</td><td className="px-4 py-2 tabular-nums">{score(g.financial)}</td><td className="px-4 py-2 tabular-nums">{g.naPct == null ? '—' : `${score(g.naPct)}%`}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Temas não contemplados na consulta ({data.uncoveredTopics.length})</CardTitle></CardHeader>
          <CardContent className="max-h-72 overflow-y-auto pt-3 text-sm">
            {!data.uncoveredTopics.length ? <p className="text-slate-500">{data.totals.topics ? 'Todos os temas da matriz aparecem em algum questionário.' : 'Nenhum tema cadastrado.'}</p> : data.uncoveredTopics.map((x) => <p key={x.id}><span className="font-mono text-xs text-slate-500">{x.code}</span> {x.name}</p>)}
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="border-b"><CardTitle className="text-base">Ranking de relevância dos temas</CardTitle></CardHeader>
        <CardContent className="p-0">
          {!data.ranking.length ? <p className="px-4 py-6 text-sm text-slate-500">Nenhum tema com dados suficientes ainda (tema sem resposta não recebe nota).</p> : (
            <div className="max-h-96 overflow-auto"><table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">#</th><th className="px-4 py-2">Tema</th><th className="px-4 py-2">Impacto</th><th className="px-4 py-2">Financeira</th></tr></thead>
              <tbody className="divide-y">{data.ranking.map((r) => (
                <tr key={r.id}><td className="px-4 py-2 tabular-nums">{r.rank}</td><td className="px-4 py-2"><span className="font-mono text-xs text-slate-500">{r.code}</span> {r.name}</td><td className="px-4 py-2 tabular-nums">{score(r.impact)}</td><td className="px-4 py-2 tabular-nums">{score(r.financial)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b"><CardTitle className="text-base">Comparação com {year - 1}</CardTitle></CardHeader>
        <CardContent className="p-0">
          {!data.comparison.length ? <p className="px-4 py-6 text-sm text-slate-500">Sem resultados de {year - 1} com o mesmo código de tema para comparar.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Tema</th><th className="px-4 py-2">Impacto {year - 1}</th><th className="px-4 py-2">Impacto {year}</th><th className="px-4 py-2">Financeira {year - 1}</th><th className="px-4 py-2">Financeira {year}</th></tr></thead>
              <tbody className="divide-y">{data.comparison.map((c) => (
                <tr key={c.code}><td className="px-4 py-2"><span className="font-mono text-xs text-slate-500">{c.code}</span> {c.name}</td><td className="px-4 py-2 tabular-nums">{score(c.impactBefore)}</td><td className="px-4 py-2 tabular-nums">{score(c.impactNow)}</td><td className="px-4 py-2 tabular-nums">{score(c.financialBefore)}</td><td className="px-4 py-2 tabular-nums">{score(c.financialNow)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </CardContent>
      </Card>
      {selected && <TopicDetail topicId={selected} year={year} onClose={() => setSelected(null)} />}
    </div>
  );
}
