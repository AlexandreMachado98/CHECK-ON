'use client';

import { ErrorBanner, ClearFilters } from '@/components/page-states';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, IdCard, Search, Truck } from 'lucide-react';
import api from '@/lib/api';
import { downloadSheet } from '@/lib/excel-kit';
import { localIsoToday } from '@/lib/electromechanical';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { KpiStrip, PageHeader, ROW_EDGE, Segmented } from '@/components/ops';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface ExpirationItem {
  kind: string;
  label: string;
  subject: { type: 'EMPLOYEE' | 'VEHICLE'; id: string; name: string };
  expiresAt: string;
  daysLeft: number;
  state: 'VENCIDO' | 'VENCE_EM_BREVE';
}
interface ExpirationReport {
  days: number;
  today: string;
  counts: { expired: number; soon: number };
  items: ExpirationItem[];
}

const WINDOWS = [
  { key: '15', label: 'Próximos 15 dias' },
  { key: '30', label: 'Próximos 30 dias' },
  { key: '60', label: 'Próximos 60 dias' },
  { key: '90', label: 'Próximos 90 dias' },
];
type Filter = 'ALL' | 'VENCIDO' | 'VENCE_EM_BREVE';

const dayBr = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
function whenText(daysLeft: number) {
  if (daysLeft < 0) return `Venceu há ${-daysLeft} ${daysLeft === -1 ? 'dia' : 'dias'}`;
  if (daysLeft === 0) return 'Vence hoje';
  return `Vence em ${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'}`;
}

/** Painel de vencimentos: CNH, documentos do veículo, laudo eletromecânico, integrações e treinamentos. */
export default function ExpirationsPage() {
  const [days, setDays] = useState('30');
  const [report, setReport] = useState<ExpirationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [who, setWho] = useState<'ALL' | 'EMPLOYEE' | 'VEHICLE'>('ALL');

  const load = useCallback(() => {
    return api
      .get<ExpirationReport>('/expirations', { params: { days } })
      .then((res) => {
        setReport(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar os vencimentos.')))
      .finally(() => setLoading(false));
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  const items = useMemo(
    () => (report?.items ?? []).filter((i) => (filter === 'ALL' || i.state === filter) && (who === 'ALL' || i.subject.type === who) && matchesSearch(search, i.subject.name, i.label)),
    [report, filter, who, search],
  );

  function exportCsv() {
    void downloadSheet('Vencimentos', `vencimentos-${localIsoToday()}.xlsx`, [
      ['Tipo', 'Colaborador / veículo', 'Documento', 'Vencimento', 'Situação'],
      ...items.map((i) => [i.subject.type === 'EMPLOYEE' ? 'Colaborador' : 'Veículo', i.subject.name, i.label, dayBr(i.expiresAt), whenText(i.daysLeft)]),
    ]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vencimentos"
        subtitle="CNH, CRLV, seguro, tacógrafo, laudo eletromecânico, integrações e treinamentos: o que já venceu e o que vence no período."
        actions={<Button variant="outline" size="sm" onClick={exportCsv} disabled={!items.length}><Download className="mr-2 h-4 w-4" aria-hidden="true" />Exportar Excel</Button>}
      />

      <KpiStrip items={[
        { key: 'v', label: 'Vencidos', value: report ? report.counts.expired : '—', sub: filter === 'VENCIDO' ? 'filtrando' : 'precisam de renovação', tone: report?.counts.expired ? 'bad' : 'ok', ratio: report && ((report?.counts.expired ?? 0) + (report?.counts.soon ?? 0)) ? report.counts.expired / ((report?.counts.expired ?? 0) + (report?.counts.soon ?? 0)) : null, active: filter === 'VENCIDO', title: 'Clique para ver só os vencidos', onClick: () => setFilter(filter === 'VENCIDO' ? 'ALL' : 'VENCIDO') },
        { key: 's', label: 'Vencem no período', value: report ? report.counts.soon : '—', sub: filter === 'VENCE_EM_BREVE' ? 'filtrando' : WINDOWS.find((w) => w.key === days)?.label.toLowerCase(), tone: report?.counts.soon ? 'warn' : 'ok', ratio: report && ((report?.counts.expired ?? 0) + (report?.counts.soon ?? 0)) ? report.counts.soon / ((report?.counts.expired ?? 0) + (report?.counts.soon ?? 0)) : null, active: filter === 'VENCE_EM_BREVE', title: 'Clique para ver só os que vencem no período', onClick: () => setFilter(filter === 'VENCE_EM_BREVE' ? 'ALL' : 'VENCE_EM_BREVE') },
      ]} />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Select value={days} onValueChange={(v) => setDays(v || '30')}>
          <SelectTrigger className="sm:w-52" aria-label="Período"><SelectValue /></SelectTrigger>
          <SelectContent>{WINDOWS.map((w) => <SelectItem key={w.key} value={w.key}>{w.label}</SelectItem>)}</SelectContent>
        </Select>
        <Segmented label="Tipo" value={who} onChange={setWho} options={[
          { value: 'ALL', label: 'Todos' },
          { value: 'EMPLOYEE', label: 'Colaboradores', count: report?.items.filter((i) => i.subject.type === 'EMPLOYEE').length },
          { value: 'VEHICLE', label: 'Veículos', count: report?.items.filter((i) => i.subject.type === 'VEHICLE').length },
        ]} />
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <Input className="pl-8" aria-label="Nome, placa ou documento" placeholder="Nome, placa ou documento" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ClearFilters active={!!search.trim() || filter !== 'ALL' || who !== 'ALL'} onClear={() => { setSearch(''); setFilter('ALL'); setWho('ALL'); }} />
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">Carregando…</p>
          ) : !items.length ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">{search || filter !== 'ALL' || who !== 'ALL' ? 'Nenhum vencimento com esse filtro.' : <>Nada vencido nem vencendo no período. Cadastre as validades no colaborador (CNH, integrações, treinamentos) e no veículo (CRLV, seguro, tacógrafo).</>}</p>
          ) : (
            <ul className="divide-y">
              {items.map((i) => {
                const expired = i.state === 'VENCIDO';
                const Icon = i.subject.type === 'EMPLOYEE' ? IdCard : Truck;
                // Abre o cadastro já filtrado (no veículo, pela placa: o nome vem como "PLACA · prefixo").
                const href = `${i.subject.type === 'EMPLOYEE' ? '/dashboard/employees' : '/dashboard/vehicles'}?busca=${encodeURIComponent(i.subject.type === 'EMPLOYEE' ? i.subject.name : i.subject.name.split(' · ')[0])}`;
                return (
                  <li key={`${i.kind}-${i.subject.id}-${i.label}`} className={`flex items-center gap-3 px-4 py-3 ${ROW_EDGE[expired ? 'bad' : 'warn']}`}>
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${expired ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}`}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">{i.label} · <Link href={href} className={`hover:underline ${i.subject.type === 'VEHICLE' ? 'plate' : ''}`} title="Abrir o cadastro">{i.subject.name}</Link></p>
                      <p className="text-xs text-slate-500">{i.subject.type === 'EMPLOYEE' ? 'Colaborador' : 'Veículo'} · vencimento {dayBr(i.expiresAt)}</p>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${expired ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                      {whenText(i.daysLeft)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
