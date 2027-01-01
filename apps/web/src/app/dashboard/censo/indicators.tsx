'use client';

import { useCallback, useEffect, useState } from 'react';
import { Leaf, Sparkles } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { opportunities, pctText, type CensusResults, type Rate } from '@/lib/census';
import { BarList, Donut, Insufficient } from '@/components/census-charts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import type { CensusTabProps } from './page';
import { AiAnalysisButton } from '@/components/ai-analysis';
import { nOf } from '@/lib/utils';

type ActionPlan = { id: string; censusId: string | null; status: string };

/** Cartão de indicador: valor, numerador/denominador e abstenções (ou "dados insuficientes"). */
export function RateTile({ label, rate, help, k }: { label: string; rate: Rate | null; help: string; k: number }) {
  return (
    <Card className="shadow-sm">
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        {!rate ? <p className="text-sm text-slate-500">Pergunta não encontrada</p> : rate.insufficient ? (
          <><p className="text-lg font-semibold text-slate-500">Dados insuficientes</p><p className="text-xs text-slate-500">{nOf(rate.valid, 'válida', 'válidas')} (mínimo {k})</p></>
        ) : rate.suppressed ? (
          <><p className="text-lg font-semibold text-slate-500">Oculto</p><p className="text-xs text-slate-500">Grupo com menos de {k} pessoas · {nOf(rate.valid, 'válida', 'válidas')} · {nOf(rate.abstentions, 'abstenção', 'abstenções')}</p></>
        ) : (
          <>
            <p className="text-2xl font-bold tabular-nums text-slate-900">{pctText(rate.pct)}</p>
            <p className="text-xs text-slate-600">{rate.numerator} de {nOf(rate.valid, 'resposta válida', 'respostas válidas')} · {nOf(rate.abstentions, 'abstenção', 'abstenções')}</p>
          </>
        )}
        <p className="text-[11px] leading-snug text-slate-500">{help}</p>
      </CardContent>
    </Card>
  );
}

export function useCensusResults(id: string | undefined) {
  const [state, setState] = useState<{ id: string; data: CensusResults } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => (id ? api.get<CensusResults>(`/censo/censuses/${id}/results`)
    .then((r) => { setState({ id, data: r.data }); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os indicadores.'))) : Promise.resolve()), [id]);
  useEffect(() => { void load(); }, [load]);
  // Resultado de outra aplicação (troca de filtro) não aparece enquanto carrega a nova.
  const data = state && state.id === id ? state.data : null;
  return { data, error, load };
}

/** Dashboard do censo: indicadores gerais, diversidade, liderança e melhoria — tudo consolidado e com supressão. */
export function CensusIndicators({ selected, reload, go }: CensusTabProps) {
  const { data, error, load } = useCensusResults(selected?.id);
  const [plans, setPlans] = useState<ActionPlan[]>([]);
  useEffect(() => {
    let alive = true;
    if (selected) api.get<ActionPlan[]>('/censo/actions', { params: { year: selected.referenceYear } }).then((r) => { if (alive) setPlans(r.data.filter((p) => p.censusId === selected.id)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [selected]);

  if (!selected) return <p className="text-sm text-slate-500">Nenhuma aplicação publicada ou encerrada nos filtros escolhidos.</p>;
  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!data) return <p className="text-sm text-slate-500">Carregando…</p>;
  const k = data.k;
  const ops = opportunities(data);

  async function suggest() {
    try {
      const { data: r } = await api.post<{ created: number; skipped: number }>(`/censo/censuses/${selected!.id}/suggest-actions`);
      notify(r.created ? `${nOf(r.created, 'sugestão criada', 'sugestões criadas')} como rascunho em Planos de ação.` : 'Nenhuma sugestão nova para estes indicadores.', 'success');
      await reload();
      go({ aba: 'planos' });
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível sugerir ações.')); }
  }
  async function toEsg() {
    if (!(await confirmAction({ title: 'Registrar na Matriz de Materialidade?', message: `Os indicadores consolidados entram como evidência de consulta em ${data!.referenceYear}, ligados aos temas S07, S10 e S11. As notas da matriz não mudam.`, confirmLabel: 'Registrar evidência' }))) return;
    try {
      const { data: r } = await api.post<{ topics: string[] }>(`/censo/censuses/${selected!.id}/esg-evidence`);
      notify(`Evidência registrada na materialidade ${data!.referenceYear}${r.topics.length ? ` (temas: ${r.topics.join(', ')})` : ' (temas S07, S10, S11 ainda não cadastrados no ano)'}.`, 'success');
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível registrar.')); }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 rounded-lg border bg-slate-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-slate-700">
          <strong>{data.title}</strong> · {nOf(data.responses, 'resposta', 'respostas')} · grupos com menos de {k} pessoas ocultos (com supressão complementar){data.fromSnapshot ? ' · consolidado guardado (respostas individuais descartadas)' : ''}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={data.insufficient} title={data.insufficient ? `Precisa de pelo menos ${k} respostas` : undefined} onClick={() => void suggest()}><Sparkles className="mr-1 h-4 w-4" />Sugerir planos de ação</Button>
          <AiAnalysisButton statusPath="/censo/analysis/status" what="o censo" disabled={data.insufficient} run={() => api.post(`/censo/censuses/${selected!.id}/analysis`)} onDone={() => void reload()} />
          <Button size="sm" variant="outline" disabled={data.insufficient} title={data.insufficient ? `Precisa de pelo menos ${k} respostas` : undefined} onClick={() => void toEsg()}><Leaf className="mr-1 h-4 w-4" />Evidência na Matriz ESG</Button>
        </div>
      </div>
      {data.insufficient && <Insufficient k={k} what="respostas no censo" />}

      <section>
        <h2 className="mb-2 text-base font-semibold">Indicadores gerais</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="shadow-sm"><CardContent className="space-y-1 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Participação estimada</p>
            <p className="text-2xl font-bold tabular-nums">{data.participation.pct == null ? '—' : pctText(data.participation.pct)}</p>
            <p className="text-xs text-slate-600">{nOf(data.responses, 'resposta válida', 'respostas válidas')} · {data.eligible ?? '—'} elegíveis</p>
            <p className="text-[11px] leading-snug text-slate-500">{data.eligible ? data.participation.note : 'Informe o total de elegíveis na configuração.'}</p>
          </CardContent></Card>
          <RateTile label="Índice de inclusão" rate={data.indicators.inclusion} k={k} help='"Concordo totalmente" + "Concordo parcialmente" na percepção de respeito e inclusão.' />
          <RateTile label="Igualdade de oportunidades" rate={data.indicators.equality} k={k} help='"Concordo totalmente" + "Concordo parcialmente".' />
          <RateTile label="Relatos de discriminação" rate={data.indicators.discrimination} k={k} help="Quem relatou ter sofrido ou presenciado situações — não é a quantidade de ocorrências comprovadas." />
          <RateTile label="Conhecem os canais de denúncia" rate={data.indicators.channels} k={k} help='Respostas "Sim".' />
          <RateTile label="Conhecem parcialmente" rate={data.indicators.channelsPartial} k={k} help="Conhecimento parcial dos canais, à parte." />
          <RateTile label="Pessoas com deficiência" rate={data.indicators.pcd} k={k} help="Representatividade entre as respostas válidas da pergunta." />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {([['gender', 'Distribuição por gênero', true], ['age', 'Distribuição por faixa etária', false], ['race', 'Distribuição por cor ou raça', false], ['pcd', 'Pessoas com deficiência', true], ['education', 'Distribuição por escolaridade', false], ['area', 'Distribuição por área de atuação', false]] as const).map(([key, title, donut]) => (
          <Card key={key} className="shadow-sm">
            <CardHeader className="border-b py-3"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
            <CardContent className="pt-4">{donut ? <Donut dist={data.diversity[key]} k={k} /> : <BarList dist={data.diversity[key]} k={k} />}</CardContent>
          </Card>
        ))}
      </section>

      <Card className="shadow-sm">
        <CardHeader className="border-b py-3"><CardTitle className="text-base">Diversidade nos cargos de liderança</CardTitle></CardHeader>
        <CardContent className="grid gap-4 pt-4 lg:grid-cols-2">
          <div><p className="mb-2 text-sm font-medium">Ocupa cargo de liderança</p><BarList dist={data.diversity.leadership} k={k} /></div>
          {!data.leadership ? <p className="text-sm text-slate-500">Pergunta de liderança não encontrada.</p> : data.leadership.leaders == null ? <Insufficient k={k} what="lideranças respondentes" /> : (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">{data.leadership.leaders} lideranças responderam.</p>
              <div><p className="mb-1 text-sm font-medium">Gênero entre as lideranças</p><BarList dist={data.leadership.gender} k={k} /></div>
              <div><p className="mb-1 text-sm font-medium">Cor ou raça entre as lideranças</p><BarList dist={data.leadership.race} k={k} /></div>
              <div><p className="mb-1 text-sm font-medium">Pessoas com deficiência entre as lideranças</p><BarList dist={data.leadership.pcd} k={k} /></div>
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="border-b py-3"><CardTitle className="text-base">Ações mais solicitadas</CardTitle></CardHeader>
          <CardContent className="pt-4">
            {data.suggestions ? <BarList dist={{ ...data.suggestions, items: [...data.suggestions.items].sort((a, b) => (b.count ?? -1) - (a.count ?? -1)) }} k={k} /> : <p className="text-sm text-slate-500">A pergunta de sugestões é de texto livre ou não existe: veja os comentários abaixo.</p>}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="border-b py-3"><CardTitle className="text-base">Oportunidades de melhoria e planos</CardTitle></CardHeader>
          <CardContent className="space-y-3 pt-4 text-sm">
            {ops.length ? <ul className="list-disc space-y-1 pl-5">{ops.map((o) => <li key={o}>{o}</li>)}</ul> : <p className="text-slate-500">{data.insufficient ? 'Sem dados suficientes.' : 'Nenhum indicador abaixo das referências.'}</p>}
            <div className="grid grid-cols-3 gap-2 text-center">
              {([[['RASCUNHO'], 'Sugestões'], [['PLANEJADO', 'EM_ANDAMENTO'], 'Em execução'], [['CONCLUIDO'], 'Concluídos']] as const).map(([st, l]) => (
                <button key={l} type="button" onClick={() => go({ aba: 'planos' })} className="rounded-md border p-2 hover:bg-slate-50"><p className="text-xl font-bold tabular-nums">{plans.filter((p) => (st as readonly string[]).includes(p.status)).length}</p><p className="text-xs text-slate-500">{l}</p></button>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card className="shadow-sm">
        <CardHeader className="border-b py-3"><CardTitle className="text-base">Todas as perguntas</CardTitle></CardHeader>
        <CardContent className="space-y-5 pt-4">
          {data.questions.map((q) => (
            <div key={q.id}>
              <p className="mb-1 text-sm font-medium"><span className="mr-2 font-mono text-xs text-slate-500">{q.externalId}</span>{q.text}</p>
              {q.dist ? <BarList dist={q.dist} k={k} /> : (
                <div className="text-sm">
                  <p className="text-slate-600">{nOf(q.comments, 'comentário', 'comentários')}.</p>
                  {q.texts ? <ul className="mt-1 max-h-60 list-disc space-y-1 overflow-y-auto pl-5 text-slate-700">{q.texts.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="text-xs text-slate-500">Comentários aparecem só com pelo menos {k} respostas, sem data e em ordem aleatória (não são exportados).</p>}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
