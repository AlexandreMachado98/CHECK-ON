'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { CENSUS_STATUS, dayBr, opportunities, pctText } from '@/lib/census';
import { endDay } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorBanner } from '@/components/page-states';
import { RateTile, useCensusResults } from './indicators';
import type { CensusTabProps } from './page';
import { nOf } from '@/lib/utils';

/** Visão geral: situação das aplicações, próximos passos e os indicadores principais da aplicação escolhida. */
export function CensusOverview({ censuses, selected, go }: CensusTabProps) {
  const { data, error, load } = useCensusResults(selected?.id);
  const [pendingPlans, setPendingPlans] = useState<{ censusId: string | null; status: string }[]>([]);
  const years = [...new Set(censuses.map((c) => c.referenceYear))].join(',');
  useEffect(() => {
    let alive = true;
    // Sugestões de plano aguardando aprovação, por aplicação (dos anos listados).
    Promise.all(years.split(',').filter(Boolean).map((y) => api.get<{ censusId: string | null; status: string }[]>('/censo/actions', { params: { year: y } }).then((r) => r.data).catch(() => [])))
      .then((all) => { if (alive) setPendingPlans(all.flat()); });
    return () => { alive = false; };
  }, [years]);
  const drafts = censuses.filter((c) => c.status === 'DRAFT');
  const open = censuses.filter((c) => c.status === 'PUBLISHED');
  const closed = censuses.filter((c) => c.status === 'CLOSED');
  type Step = { text: string; tab: string; censo?: string; label: string };
  const steps: Step[] = [];
  if (!censuses.length) steps.push({ text: 'Cadastre o modelo inicial VISTEC 2027 (12 perguntas), importe outro CSV ou crie do zero.', tab: 'questionarios', label: 'Ir para Questionários' });
  for (const d of drafts) steps.push(d.dpoValid ? { text: `"${d.title}": validado pelo DPO, pronto para publicar.`, tab: 'questionarios', censo: d.id, label: 'Publicar' } : { text: `"${d.title}": registre a validação do encarregado de dados (DPO) antes de publicar.`, tab: 'questionarios', censo: d.id, label: 'Validar com o DPO' });
  for (const p of open) {
    if (!p.responses) steps.push({ text: `"${p.title}": publicado e ainda sem respostas. Divulgue o link ou o QR Code.`, tab: 'questionarios', censo: p.id, label: 'Divulgar' });
    if (!p.eligibleCount) steps.push({ text: `"${p.title}": informe o total de colaboradores elegíveis para calcular a participação.`, tab: 'questionarios', censo: p.id, label: 'Configurar' });
  }
  for (const c of closed) {
    const pend = pendingPlans.filter((a) => a.censusId === c.id && a.status === 'RASCUNHO').length;
    if (pend) steps.push({ text: `"${c.title}": ${nOf(pend, 'sugestão de plano de ação', 'sugestões de plano de ação')} aguardando aprovação.`, tab: 'planos', censo: c.id, label: 'Ver sugestões' });
    if (!c.validatedAt) steps.push({ text: `"${c.title}": encerrado; registre a análise e a validação da gestão antes do relatório.`, tab: 'relatorios', censo: c.id, label: 'Validar' });
  }
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        {[['Rascunhos', drafts.length], ['Publicados', open.length], ['Encerrados', closed.length]].map(([l, n]) => (
          <Card key={l} className="shadow-sm"><CardContent className="p-4"><p className="text-xs uppercase tracking-wide text-slate-500">{l}</p><p className="text-2xl font-bold tabular-nums">{n}</p></CardContent></Card>
        ))}
      </div>
      {steps.length > 0 && (
        <Card className="border-amber-200 bg-amber-50 shadow-sm"><CardContent className="p-4 text-sm text-amber-900">
          <p className="mb-1 font-semibold">Próximos passos</p>
          <ul className="space-y-1.5">{steps.map((st) => (
            <li key={st.text} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <span>• {st.text}</span>
              <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={() => go(st.censo ? { aba: st.tab, censo: st.censo } : { aba: st.tab })}>{st.label}</Button>
            </li>
          ))}</ul>
        </CardContent></Card>
      )}
      {selected && (
        <Card className="shadow-sm">
          <CardHeader className="border-b py-3"><CardTitle className="text-base">{selected.title} <span className={`ml-2 rounded-md border px-2 py-0.5 text-xs font-normal ${CENSUS_STATUS[selected.status]?.badge}`}>{CENSUS_STATUS[selected.status]?.label}</span></CardTitle></CardHeader>
          <CardContent className="space-y-4 pt-4">
            <p className="text-sm text-slate-600">{selected.referenceYear}{selected.unitName ? ` · ${selected.unitName}` : ''} · {selected.startsAt ? `de ${dayBr(selected.startsAt)} ` : ''}{selected.endsAt ? `até ${dayBr(endDay(selected.endsAt))}` : 'sem prazo'} · {nOf(selected.responses, 'resposta', 'respostas')}</p>
            {error && <ErrorBanner message={error} onRetry={() => void load()} />}
            {data && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card className="shadow-sm"><CardContent className="space-y-1 p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Participação estimada</p><p className="text-2xl font-bold tabular-nums">{data.participation.pct == null ? '—' : pctText(data.participation.pct)}</p><p className="text-xs text-slate-600">{data.eligible ? `${data.responses} de ${data.eligible} elegíveis` : `${nOf(data.responses, 'resposta', 'respostas')} · informe os elegíveis em Configurar`}</p></CardContent></Card>
                  <RateTile label="Índice de inclusão" rate={data.indicators.inclusion} k={data.k} help="Concordo totalmente + parcialmente." />
                  <RateTile label="Igualdade de oportunidades" rate={data.indicators.equality} k={data.k} help="Concordo totalmente + parcialmente." />
                  <RateTile label="Canais de denúncia" rate={data.indicators.channels} k={data.k} help="Conhecem (Sim)." />
                </div>
                {opportunities(data).length > 0 && <div className="text-sm"><p className="font-medium">Oportunidades de melhoria</p><ul className="list-disc pl-5 text-slate-700">{opportunities(data).map((o) => <li key={o}>{o}</li>)}</ul></div>}
                <Button size="sm" variant="outline" onClick={() => go({ aba: 'indicadores' })}>Ver todos os indicadores</Button>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
