'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { RECOMMENDED_MIN, PILLARS, PILLAR_COLORS, STATUS_BADGES, STATUS_LABELS, score, type DimensionStats, type EsgResults, type MaterialityStatus } from '@/lib/esg';
import { TopicDetail } from './matrix';
import { nOf } from '@/lib/utils';

const two = (v: number) => v.toFixed(2).replace('.', ',');

/** Média de uma dimensão com barra (0 a 5) e a marca do limite de materialidade. */
function Dim({ d, limit }: { d: DimensionStats; limit: number }) {
  if (d.insufficient || d.average == null) return <span className="text-slate-500">Dados insuficientes ({nOf(d.valid, 'válida', 'válidas')})</span>;
  const over = d.average >= limit;
  return (
    <span className="block min-w-36">
      <span className="flex items-baseline gap-1.5"><strong className={`text-sm tabular-nums ${over ? 'text-slate-900' : 'text-slate-600'}`}>{two(d.average)}</strong><span>{d.band ?? '—'}</span><span className="text-slate-400">· {nOf(d.valid, 'válida', 'válidas')}</span></span>
      <span className="relative mt-1 block h-1.5 w-full rounded bg-slate-100">
        <span className={`absolute inset-y-0 left-0 rounded ${over ? 'bg-rose-500' : 'bg-slate-400'}`} style={{ width: `${(d.average / 5) * 100}%` }} />
        <span className="absolute -top-0.5 h-2.5 w-px bg-slate-700" style={{ left: `${(limit / 5) * 100}%` }} title={`Limite ${score(limit)}`} />
      </span>
    </span>
  );
}

/** Indicadores e resultados: médias (sem NA), faixas, situação por tema e a metodologia (configurável). */
export function EsgResultsTab({ year }: { year: number }) {
  const [data, setData] = useState<EsgResults | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<MaterialityStatus | ''>('');
  const [bands, setBands] = useState<{ from: string; label: string }[]>([]);
  const [limit, setLimit] = useState('4');
  const [minValid, setMinValid] = useState('3');
  const [methodology, setMethodology] = useState('');
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [pillar, setPillar] = useState('');
  const [sort, setSort] = useState<'codigo' | 'impacto' | 'financeira'>('codigo');
  const [detail, setDetail] = useState<string | null>(null);

  const load = useCallback(() => api.get<EsgResults>('/esg/results', { params: { year } }).then((r) => {
    setData(r.data);
    setBands(r.data.settings.bands.map((b) => ({ from: String(b.from).replace('.', ','), label: b.label })));
    setLimit(String(r.data.settings.materialityLimit).replace('.', ','));
    setMinValid(String(r.data.settings.minValidAnswers));
    setMethodology(r.data.settings.methodology ?? '');
    setError('');
  }).catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os resultados.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  async function saveSettings(minOverride?: number) {
    const num = (v: string) => Number(v.replace(',', '.'));
    const min = minOverride ?? Number(minValid);
    if (!Number.isInteger(min) || min < 1) { notify('O mínimo de avaliações válidas deve ser um número inteiro a partir de 1.'); return; }
    if (data && min < RECOMMENDED_MIN && min < data.settings.minValidAnswers && !(await confirmAction({
      title: `Reduzir o mínimo para ${nOf(min, 'avaliação válida', 'avaliações válidas')}?`,
      message: `Abaixo de ${RECOMMENDED_MIN}, um tema passa a ser classificado com a opinião de ${min === 1 ? 'uma única pessoa' : `apenas ${min} pessoas`}:\n\n• uma resposta isolada pode tornar um tema material (ou tirá-lo da matriz);\n• a média muda muito a cada nova resposta, e a matriz fica instável;\n• o resultado perde força em auditoria e relatório ESG (o relatório mostra o mínimo usado);\n• com poucos respondentes por público, fica mais fácil deduzir quem respondeu.\n\nOs resultados são recalculados na hora e os temas com base pequena ficam marcados. Dá para voltar ao valor anterior quando quiser.`,
      confirmLabel: `Reduzir para ${min}`,
      danger: true,
    }))) return;
    const parsed = bands.map((b) => ({ from: num(b.from), label: b.label.trim() }));
    if (parsed.some((b) => !Number.isFinite(b.from) || b.from < 1 || b.from > 5)) { notify('O início de cada faixa precisa ser um número de 1 a 5.'); return; }
    if (parsed.some((b) => !b.label)) { notify('Dê um nome para cada faixa.'); return; }
    if (parsed.some((b, i) => i > 0 && b.from <= parsed[i - 1].from)) { notify('As faixas precisam estar em ordem crescente, sem repetir o início.'); return; }
    if (!(num(limit) >= 1 && num(limit) <= 5)) { notify('O limite de materialidade precisa ser de 1 a 5.'); return; }
    setSaving(true);
    try {
      await api.put('/esg/settings', { bands: bands.map((b) => ({ from: num(b.from), label: b.label.trim() })), materialityLimit: num(limit), minValidAnswers: min, methodology: methodology.trim() || null });
      setMinValid(String(min));
      notify('Metodologia salva. Os resultados foram recalculados.', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar a metodologia.'));
    } finally {
      setSaving(false);
    }
  }

  function exportCsv() {
    if (!data) return;
    void downloadSheet('Indicadores de materialidade', `indicadores-materialidade-${year}.xlsx`, [
      ['codigo', 'tema', 'pilar', 'media_impacto', 'validas_impacto', 'na_impacto', 'faixa_impacto', 'media_financeira', 'validas_financeira', 'na_financeira', 'faixa_financeira', 'situacao', 'avaliacao_gestao_impacto', 'avaliacao_gestao_financeira'],
      ...data.topics.map((t) => [t.code, t.name, PILLARS[t.pillar], score(t.impact.average), String(t.impact.valid), String(t.impact.na), t.impact.insufficient ? 'Dados insuficientes' : t.impact.band ?? '', score(t.financial.average), String(t.financial.valid), String(t.financial.na), t.financial.insufficient ? 'Dados insuficientes' : t.financial.band ?? '', STATUS_LABELS[t.status], score(t.managementImpact), score(t.managementFinancial)].map(csvSafe)),
    ]);
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!data) return <p className="text-sm text-slate-500">Carregando…</p>;
  const q = query.trim().toLowerCase();
  const avg = (d: { average: number | null; insufficient: boolean }) => (d.insufficient || d.average == null ? -1 : d.average);
  const shown = data.topics
    .filter((t) => (!filter || t.status === filter) && (!pillar || t.pillar === pillar) && (!q || `${t.code} ${t.name}`.toLowerCase().includes(q)))
    .sort((a, b) => (sort === 'impacto' ? avg(b.impact) - avg(a.impact) : sort === 'financeira' ? avg(b.financial) - avg(a.financial) : a.code.localeCompare(b.code, 'pt-BR', { numeric: true })));
  const counts = Object.fromEntries((Object.keys(STATUS_LABELS) as MaterialityStatus[]).map((st) => [st, data.topics.filter((t) => t.status === st).length])) as Record<MaterialityStatus, number>;
  const material = counts.AMBAS + counts.IMPACTO + counts.FINANCEIRA;
  const num = (v: string) => Number(v.replace(',', '.'));
  const dirty = JSON.stringify(bands.map((b) => [num(b.from), b.label.trim()])) !== JSON.stringify(data.settings.bands.map((b) => [b.from, b.label]))
    || num(limit) !== data.settings.materialityLimit || Number(minValid) !== data.settings.minValidAnswers || methodology.trim() !== (data.settings.methodology ?? '');
  const bandRange = (i: number) => { const from = num(bands[i].from); const next = bands[i + 1] ? num(bands[i + 1].from) : null; return Number.isFinite(from) ? `${two(from)} a ${next != null && Number.isFinite(next) ? two(Math.max(from, next - 0.01)) : '5,00'}` : '—'; };
  const small = (d: { valid: number; insufficient: boolean }) => !d.insufficient && d.valid < RECOMMENDED_MIN;
  const smallCount = data.topics.filter((t) => small(t.impact) || small(t.financial)).length;

  return (
    <div className="space-y-6">
      <Card className="shadow-sm">
        <CardHeader className="flex flex-col gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Resultados consolidados — {year}</CardTitle>
            {data.topics.length > 0 && <p className="text-xs text-slate-500">{nOf(data.topics.length, 'tema', 'temas')} · {nOf(material, 'material', 'materiais')}{counts.PENDENTE ? ` · ${nOf(counts.PENDENTE, 'pendente', 'pendentes')} de avaliação` : ''}{smallCount ? ` · ${smallCount} com base pequena` : ''}</p>}
          </div>
          <Button variant="outline" onClick={exportCsv} disabled={!data.topics.length}><Download className="mr-1.5 h-4 w-4" />Exportar Excel</Button>
        </CardHeader>
        {data.topics.length > 0 && (
          <div className="flex flex-col gap-2 border-b px-4 py-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <button type="button" onClick={() => setFilter('')} className={`rounded-md border px-2 py-1 ${!filter ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>Todos ({data.topics.length})</button>
              {(Object.keys(STATUS_LABELS) as MaterialityStatus[]).filter((st) => counts[st]).map((st) => (
                <button key={st} type="button" onClick={() => setFilter(filter === st ? '' : st)} className={`rounded-md border px-2 py-1 ${filter === st ? 'ring-2 ring-slate-800 ring-offset-1' : ''} ${STATUS_BADGES[st]}`}>{STATUS_LABELS[st]} ({counts[st]})</button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Input className="h-9 w-56" placeholder="Buscar tema ou código" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar tema" />
              <select className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={pillar} onChange={(e) => setPillar(e.target.value)} aria-label="Pilar">
                <option value="">Todos os pilares</option>
                {Object.entries(PILLARS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Ordenar">
                <option value="codigo">Ordenar por código</option>
                <option value="impacto">Maior média de impacto</option>
                <option value="financeira">Maior média financeira</option>
              </select>
            </div>
          </div>
        )}
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-4 py-2 text-sm">
            <Label htmlFor="m-min-quick" className="font-medium">Mínimo de avaliações válidas por tema</Label>
            <Input id="m-min-quick" className="h-8 w-16" inputMode="numeric" value={minValid} onChange={(e) => setMinValid(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            <Button size="sm" variant="outline" disabled={saving || Number(minValid) === data.settings.minValidAnswers || !minValid} onClick={() => void saveSettings()}>{saving ? 'Aplicando…' : 'Aplicar'}</Button>
            <span className="text-xs text-slate-500">Recomendado: {RECOMMENDED_MIN} ou mais. Abaixo do mínimo o tema fica “Pendente de avaliação”.</span>
            {data.settings.minValidAnswers < RECOMMENDED_MIN && (
              <span className="flex w-full items-center gap-1 text-xs text-amber-800"><AlertTriangle className="h-3.5 w-3.5" />Mínimo atual de {data.settings.minValidAnswers}: classificação com base pequena{smallCount ? ` em ${nOf(smallCount, 'tema, marcado', 'temas, marcados')} abaixo` : ''}. Use só como leitura preliminar.</span>
            )}
          </div>
          <p className="px-4 pt-3 text-xs text-slate-600">
            Média = soma das notas válidas ÷ quantidade de notas válidas (ponderada pelo peso de cada público). NA não conta como zero nem entra na quantidade.{' '}
            {data.settings.minValidAnswers === 1 ? 'Sem avaliação válida' : `Com menos de ${data.settings.minValidAnswers} avaliações válidas`}: “Dados insuficientes”. Material a partir de {score(data.settings.materialityLimit)}.
            Os resultados subsidiam a análise técnica e a validação da gestão; não a substituem.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Tema</th><th className="px-4 py-2">Pilar</th><th className="px-4 py-2">Impacto (média · faixa · válidas)</th><th className="px-4 py-2">NA</th><th className="px-4 py-2">Financeira (média · faixa · válidas)</th><th className="px-4 py-2">NA</th><th className="px-4 py-2">Situação</th></tr></thead>
              <tbody className="divide-y">
                {shown.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2"><button type="button" className="text-left hover:underline" onClick={() => setDetail(t.id)} title="Ver notas por público"><span className="font-mono text-xs text-slate-500">{t.code}</span> {t.name}</button></td>
                    <td className="px-4 py-2"><span className={`rounded-md border px-2 py-0.5 text-xs ${PILLAR_COLORS[t.pillar].badge}`}>{PILLARS[t.pillar]}</span></td>
                    <td className="px-4 py-2 text-xs"><Dim d={t.impact} limit={data.settings.materialityLimit} />{small(t.impact) && <span className="block text-amber-700" title={`Menos de ${RECOMMENDED_MIN} avaliações válidas`}>base pequena</span>}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-xs tabular-nums">{t.impact.na}{t.impact.valid + t.impact.na ? ` (${Math.round((t.impact.na / (t.impact.valid + t.impact.na)) * 100)}%)` : ''}</td>
                    <td className="px-4 py-2 text-xs"><Dim d={t.financial} limit={data.settings.materialityLimit} />{small(t.financial) && <span className="block text-amber-700" title={`Menos de ${RECOMMENDED_MIN} avaliações válidas`}>base pequena</span>}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-xs tabular-nums">{t.financial.na}{t.financial.valid + t.financial.na ? ` (${Math.round((t.financial.na / (t.financial.valid + t.financial.na)) * 100)}%)` : ''}</td>
                    <td className="px-4 py-2"><span className={`inline-block min-w-32 rounded-md border px-2 py-0.5 text-xs ${STATUS_BADGES[t.status]}`}>{STATUS_LABELS[t.status]}</span></td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">{data.topics.length ? 'Nenhum tema com esses filtros.' : <>Nenhum tema em {year}. Cadastre ou importe os temas em <a className="underline" href={`?ano=${year}&aba=matriz`}>Matriz de materialidade</a> e aplique um questionário.</>}</td></tr>}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b"><CardTitle className="text-base">Metodologia e classificação</CardTitle></CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div>
            <p className="mb-2 text-sm font-medium text-slate-800">Faixas de classificação (de “a partir de” até a próxima faixa)</p>
            <div className="space-y-2">
              {bands.map((b, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input className="w-24" inputMode="decimal" value={b.from} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} aria-label={`Início da faixa ${i + 1}`} />
                  <Input className="w-48" maxLength={40} value={b.label} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label={`Nome da faixa ${i + 1}`} />
                  <span className="w-28 text-xs tabular-nums text-slate-500">{bandRange(i)}</span>
                  {bands.length > 2 && <button type="button" className="text-xs text-rose-700 underline" onClick={() => setBands(bands.filter((_, j) => j !== i))}>remover</button>}
                </div>
              ))}
              {bands.length < 10 && <button type="button" className="text-xs text-emerald-700 underline" onClick={() => setBands([...bands, { from: '', label: '' }])}>Adicionar faixa</button>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="m-limit">Limite de materialidade (média a partir de)</Label><Input id="m-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></div>
            <div>
              <Label htmlFor="m-min">Mínimo de avaliações válidas por dimensão</Label>
              <Input id="m-min" inputMode="numeric" value={minValid} onChange={(e) => setMinValid(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              <p className={`mt-1 text-xs ${Number(minValid) > 0 && Number(minValid) < RECOMMENDED_MIN ? 'text-amber-800' : 'text-slate-500'}`}>{Number(minValid) > 0 && Number(minValid) < RECOMMENDED_MIN ? `Abaixo de ${RECOMMENDED_MIN}: poucas respostas decidem a classificação. Use como leitura preliminar.` : `Recomendado: ${RECOMMENDED_MIN} ou mais.`}</p>
            </div>
          </div>
          <div><Label htmlFor="m-text">Metodologia adotada (sai no relatório)</Label><textarea id="m-text" rows={4} maxLength={5000} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={methodology} onChange={(e) => setMethodology(e.target.value)} placeholder="Ex.: pesos iguais para todos os públicos; escala de 1 a 5; NA fora das médias…" /></div>
          <p className="text-xs text-slate-600">Pesos atuais: {data.weights.map((w) => `${w.name} ${score(w.weight)}`).join(' · ')} (altere em Partes interessadas).{data.settings.updatedByName ? ` Última alteração por ${data.settings.updatedByName}.` : ''}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={saving || !dirty} onClick={() => void saveSettings()}>{saving ? 'Salvando…' : 'Salvar metodologia'}</Button>
            {dirty && <><span className="text-xs text-amber-800">Alterações não salvas: os resultados acima ainda usam a metodologia anterior.</span><button type="button" className="text-xs underline" onClick={() => void load()}>Descartar</button></>}
          </div>
        </CardContent>
      </Card>
      {detail && <TopicDetail topicId={detail} year={year} onClose={() => setDetail(null)} />}
    </div>
  );
}
