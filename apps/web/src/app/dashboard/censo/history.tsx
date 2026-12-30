'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import type { CensusHistory, HistoryPoint } from '@/lib/census';
import { HistoryTable, LineChart } from '@/components/census-charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorBanner } from '@/components/page-states';
import type { CensusTabProps } from './page';

function Metric({ title, series, help }: { title: string; series: { label: string; points: HistoryPoint[] }[]; help?: string }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="border-b py-3"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3 pt-4">
        {help && <p className="text-xs text-slate-500">{help}</p>}
        <LineChart series={series} />
        <HistoryTable series={series} />
      </CardContent>
    </Card>
  );
}

/** Histórico das aplicações: evolução por ano, diferença em pontos percentuais e só entre perguntas comparáveis. */
export function CensusHistoryTab({ unit }: CensusTabProps) {
  const [data, setData] = useState<CensusHistory | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get<CensusHistory>('/censo/history', { params: unit ? { unit } : {} })
    .then((r) => { setData(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar o histórico.'))), [unit]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!data) return <p className="text-sm text-slate-500">Carregando…</p>;
  if (!data.applications.length) return <p className="text-sm text-slate-500">Nenhuma aplicação publicada ou encerrada ainda.</p>;
  return (
    <div className="space-y-4">
      <Card className="shadow-sm">
        <CardHeader className="border-b py-3"><CardTitle className="text-base">Aplicações</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto pt-3">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Ano</th><th>Aplicação</th><th>Unidade</th><th>Respostas</th><th>Elegíveis</th><th>Grupo mínimo</th></tr></thead>
            <tbody className="divide-y">{data.applications.map((a) => <tr key={a.censusId}><td className="py-1">{a.year}</td><td>{a.title}</td><td>{a.unit ?? '—'}</td><td className="tabular-nums">{a.responses}</td><td className="tabular-nums">{a.eligible ?? '—'}</td><td>{a.k}</td></tr>)}</tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">Os anos só são ligados no gráfico quando a pergunta (texto e alternativas) é a mesma. Diferenças em pontos percentuais (p.p.).</p>
          {data.applications.length < 2 && <p className="mt-1 text-xs text-amber-800">Só uma aplicação até agora: a evolução (linha e diferença em p.p.) aparece a partir da segunda aplicação comparável.</p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Metric title="Participação dos colaboradores (estimada)" series={[{ label: 'Participação', points: data.participation }]} />
        <Metric title="Percepção de inclusão" series={[{ label: 'Índice de inclusão', points: data.inclusion }]} />
        <Metric title="Igualdade de oportunidades" series={[{ label: 'Igualdade', points: data.equality }]} />
        <Metric title="Relatos de discriminação" series={[{ label: 'Relatos', points: data.discrimination }]} help="Participantes que relataram ter sofrido ou presenciado — não ocorrências comprovadas." />
        <Metric title="Conhecimento dos canais de denúncia" series={[{ label: 'Conhecem', points: data.channels }]} />
        <Metric title="Inclusão de pessoas com deficiência" series={[{ label: 'PcD', points: data.pcd }]} />
        <Metric title="Representatividade por gênero" series={data.gender.map((g) => ({ label: g.label, points: g.points }))} />
        <Metric title="Representatividade racial" series={data.race.map((g) => ({ label: g.label, points: g.points }))} />
      </div>
    </div>
  );
}
