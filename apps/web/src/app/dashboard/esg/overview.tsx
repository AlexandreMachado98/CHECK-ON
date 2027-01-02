'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorBanner } from '@/components/page-states';
import { PILLAR_COLORS, STATUS_BADGES, STATUS_LABELS, criticalityOf, score, type EsgResults, type Pillar, type TopicResult } from '@/lib/esg';
import { MatrixChart, TopicDetail } from './matrix';
import { nOf } from '@/lib/utils';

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

function Stat({ label, value, hint, onClick }: { label: string; value: string | number; hint?: string; onClick?: () => void }) {
  const body = <><p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</p>{hint && <p className="text-xs text-slate-500">{hint}</p>}</>;
  return (
    <Card className="shadow-sm">
      {onClick
        ? <button type="button" onClick={onClick} className="block w-full rounded-xl p-4 text-left hover:bg-slate-50" title={`Abrir ${label.toLowerCase()}`}>{body}</button>
        : <CardContent className="p-4">{body}</CardContent>}
    </Card>
  );
}

/** Código + nome do tema, clicável para abrir as notas por público. */
function TopicLink({ code, name, onOpen }: { code: string; name: string; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className="text-left hover:underline"><span className="font-mono text-xs text-slate-500">{code}</span> <span className="text-slate-900">{name}</span></button>;
}

/** Diferença entre anos com seta (sobe/desce), sem julgar se é bom ou ruim. */
function Delta({ now, before }: { now: number | null; before: number | null }) {
  if (now == null || before == null) return null;
  const d = now - before;
  if (Math.abs(d) < 0.005) return <span className="ml-1 text-xs text-slate-400">=</span>;
  return <span className={`ml-1 text-xs ${d > 0 ? 'text-sky-700' : 'text-slate-500'}`}>{d > 0 ? '▲' : '▼'} {score(Math.abs(d))}</span>;
}

/** Visão geral do ano: números reais do sistema (sem dado ilustrativo). */
export function EsgOverview({ year, onTab }: { year: number; onTab: (aba: string) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [results, setResults] = useState<EsgResults | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [plans, setPlans] = useState<{ topicId: string | null; status: string; dueDate: string | null }[]>([]);
  const [validated, setValidated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api.get<Overview>('/esg/overview', { params: { year } }),
      api.get<EsgResults>('/esg/results', { params: { year } }),
      api.get<{ topicId: string | null; status: string; dueDate: string | null }[]>('/esg/actions', { params: { year } }).catch(() => ({ data: [] })),
      api.get<unknown[]>('/esg/validations', { params: { year } }).catch(() => ({ data: [] })),
    ])
      .then(([o, r, a, v]) => { if (alive) { setData(o.data); setResults(r.data); setPlans(a.data); setValidated(v.data.length > 0); setError(''); } })
      .catch((e) => { if (alive) setError(apiErrorMessage(e, 'Não foi possível carregar a visão geral.')); });
    return () => { alive = false; };
  }, [year, attempt]);

  if (error) return <ErrorBanner message={error} onRetry={() => { setError(''); setAttempt((n) => n + 1); }} />;
  if (!data || !results) return <p className="text-sm text-slate-500">Carregando…</p>;
  const t = data.totals;
  const maxPart = Math.max(1, ...data.participation.map((p) => p.responses));
  const open = (id: string) => setSelected(id);

  // Próximos passos, na ordem do trabalho, a partir do que está registrado.
  const bands = results.settings.bands;
  const criticalFrom = bands.length ? Math.max(...bands.map((b) => b.from)) : 4.5;
  const covered = new Set(plans.filter((p) => ['PLANEJADO', 'EM_ANDAMENTO', 'CONCLUIDO'].includes(p.status)).map((p) => p.topicId));
  const needPlan = results.topics.filter((x) => criticalityOf(x, criticalFrom) && !covered.has(x.id)).length;
  const suggestions = plans.filter((p) => p.status === 'SUGERIDO').length;
  const today = new Date().toISOString().slice(0, 10);
  const late = plans.filter((p) => ['PLANEJADO', 'EM_ANDAMENTO'].includes(p.status) && p.dueDate && p.dueDate.slice(0, 10) < today).length;
  const steps: { text: string; tab: string; label: string }[] = [];
  if (!t.topics) steps.push({ text: `Cadastrar ou importar os temas de ${year}.`, tab: 'matriz', label: 'Matriz' });
  else {
    if (!t.surveys) steps.push({ text: 'Criar o questionário (ou cadastrar o modelo VISTEC).', tab: 'questionarios', label: 'Questionários' });
    else if (!t.published && !t.responses) steps.push({ text: 'Publicar o questionário para os links receberem respostas.', tab: 'questionarios', label: 'Questionários' });
    else if (!t.responses) steps.push({ text: 'Enviar os links ou o QR Code aos públicos: ainda não há respostas.', tab: 'questionarios', label: 'Compartilhar' });
    if (data.uncoveredTopics.length && t.surveys) steps.push({ text: `${nOf(data.uncoveredTopics.length, 'tema não aparece', 'temas não aparecem')} em nenhum questionário.`, tab: 'questionarios', label: 'Questionários' });
    if (t.responses && t.pending) steps.push({ text: `${nOf(t.pending, 'tema', 'temas')} sem avaliações suficientes: colete mais respostas ou registre outras consultas.`, tab: 'partes', label: 'Partes interessadas' });
    if (needPlan) steps.push({ text: `${nOf(needPlan, 'tema crítico ou alto', 'temas críticos ou altos')} sem plano de ação.`, tab: 'matriz', label: 'Ver na matriz' });
    if (suggestions) steps.push({ text: `${nOf(suggestions, 'sugestão de plano', 'sugestões de plano')} aguardando aprovação.`, tab: 'planos', label: 'Planos de ação' });
    if (late) steps.push({ text: `${nOf(late, 'plano', 'planos')} com prazo vencido.`, tab: 'planos', label: 'Planos de ação' });
    if (t.responses && !validated) steps.push({ text: 'Registrar a validação da gestão (o relatório sai como leitura preliminar até lá).', tab: 'relatorios', label: 'Relatórios' });
  }

  return (
    <div className="space-y-6">
      <Card className={`shadow-sm ${steps.length ? 'border-sky-200' : 'border-emerald-200'}`}>
        <CardContent className="p-4">
          {steps.length ? (
            <>
              <p className="mb-2 text-sm font-semibold text-slate-900">Próximos passos em {year}</p>
              <ul className="space-y-1.5 text-sm">
                {steps.map((st) => (
                  <li key={st.text} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-slate-700">• {st.text}</span>
                    <button type="button" className="w-fit shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50" onClick={() => onTab(st.tab)}>{st.label}</button>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-sm text-emerald-800">Tudo em dia em {year}: consulta feita, temas avaliados, planos cobrindo os temas críticos e validação registrada.</p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Temas cadastrados" value={t.topics} onClick={() => onTab('matriz')} />
        <Stat label="Respostas recebidas" value={t.responses} hint={`${t.published} de ${t.surveys} questionários publicados`} onClick={() => onTab('respostas')} />
        <Stat label="Grupos consultados" value={t.groupsConsulted} onClick={() => onTab('partes')} />
        <Stat label="Temas prioritários" value={t.material} hint={`${t.pending} pendentes de avaliação`} onClick={() => onTab('indicadores')} />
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
                <div className="flex justify-between gap-2 text-sm"><span className="text-slate-800">{p.group}</span><span className="shrink-0 whitespace-nowrap tabular-nums text-slate-600">{nOf(p.responses, 'resposta', 'respostas')}</span></div>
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
                    <span className="min-w-0"><TopicLink code={x.code} name={x.name} onOpen={() => open(x.id)} /></span>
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
            {!data.critical.length ? <p className="text-slate-500">Nenhum tema na faixa crítica.</p> : data.critical.map((x) => <p key={x.id}><TopicLink code={x.code} name={x.name} onOpen={() => open(x.id)} /></p>)}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Pendentes de avaliação ({data.pendingTopics.length})</CardTitle></CardHeader>
          <CardContent className="max-h-60 overflow-y-auto pt-3 text-sm">
            {!data.pendingTopics.length ? <p className="text-slate-500">Todos os temas têm dados suficientes.</p> : data.pendingTopics.map((x) => <p key={x.id}><TopicLink code={x.code} name={x.name} onOpen={() => open(x.id)} /></p>)}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b"><CardTitle className="text-base">Cobertura dos temas por público</CardTitle></CardHeader>
          <CardContent className="pt-3 text-sm">
            <div className="space-y-2">
              {data.coverage.filter((c) => c.active).map((c) => (
                <div key={c.groupId}>
                  <div className="flex justify-between gap-2"><span className="text-slate-800">{c.name}</span><span className="shrink-0 tabular-nums text-slate-600">{c.topics} de {t.topics}</span></div>
                  <div className="mt-1 h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-sky-600" style={{ width: `${t.topics ? (c.topics / t.topics) * 100 : 0}%` }} /></div>
                </div>
              ))}
              {data.coverage.some((c) => !c.active) && <p className="text-xs text-slate-400">Públicos inativos não aparecem aqui.</p>}
            </div>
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
                <tr key={r.id}><td className="px-4 py-2 tabular-nums">{r.rank}</td><td className="px-4 py-2"><TopicLink code={r.code} name={r.name} onOpen={() => open(r.id)} /></td><td className="px-4 py-2 tabular-nums">{score(r.impact)}</td><td className="px-4 py-2 tabular-nums">{score(r.financial)}</td></tr>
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
                <tr key={c.code}><td className="px-4 py-2"><span className="font-mono text-xs text-slate-500">{c.code}</span> {c.name}</td><td className="px-4 py-2 tabular-nums">{score(c.impactBefore)}</td><td className="whitespace-nowrap px-4 py-2 tabular-nums">{score(c.impactNow)}<Delta now={c.impactNow} before={c.impactBefore} /></td><td className="px-4 py-2 tabular-nums">{score(c.financialBefore)}</td><td className="whitespace-nowrap px-4 py-2 tabular-nums">{score(c.financialNow)}<Delta now={c.financialNow} before={c.financialBefore} /></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </CardContent>
      </Card>
      {selected && <TopicDetail topicId={selected} year={year} onClose={() => setSelected(null)} />}
    </div>
  );
}
