'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Download, Search, TriangleAlert } from 'lucide-react';
import api from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { dayBr, localIsoToday } from '@/lib/electromechanical';
import { matchesSearch } from '@/lib/search';
import { driverExportRows, driverTotals, routeExportRows, summarizeRoutes, type RouteReport } from '@/lib/routes';
import { apiErrorMessage } from '@/lib/types';
import { formatKm } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const PERIODS = [
  { key: '7d', label: 'Últimos 7 dias' },
  { key: '30d', label: 'Últimos 30 dias' },
  { key: '90d', label: 'Últimos 90 dias' },
  { key: '12m', label: 'Últimos 12 meses' },
  { key: 'custom', label: 'Escolher datas' },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];
const ALL = 'ALL';
const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '—');

/** Km rodados por rota e por motorista, com os dados do motorista e se ele fez o checklist do veículo no dia. */
export default function RoutesPage() {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [from, setFrom] = useState(() => `${localIsoToday().slice(0, 8)}01`);
  const [to, setTo] = useState(() => localIsoToday());
  const [report, setReport] = useState<RouteReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [driverId, setDriverId] = useState(ALL);
  const [vehicleId, setVehicleId] = useState(ALL);
  const [status, setStatus] = useState<'ALL' | 'OPEN' | 'DONE'>(ALL);

  const datesOk = period !== 'custom' || (!!from && !!to && from <= to);

  // O estado só muda quando a resposta chega.
  const load = useCallback(() => {
    if (!datesOk) return Promise.resolve();
    return api
      .get<RouteReport>('/routes/report', { params: period === 'custom' ? { from, to } : { period } })
      .then((res) => {
        setReport(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar o relatório de rotas.')))
      .finally(() => setLoading(false));
  }, [period, from, to, datesOk]);

  useEffect(() => { void load(); }, [load]);

  const all = useMemo(() => report?.rows ?? [], [report]);
  // Motoristas e veículos que aparecem no período, para os filtros.
  const drivers = useMemo(() => [...new Map(all.map((r) => [r.driver.id, r.driver.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const vehicles = useMemo(() => [...new Map(all.map((r) => [r.vehicle.id, r.vehicle.prefix ? `${r.vehicle.plate} · ${r.vehicle.prefix}` : r.vehicle.plate])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);

  const rows = useMemo(
    () =>
      all.filter(
        (r) =>
          (driverId === ALL || r.driver.id === driverId) &&
          (vehicleId === ALL || r.vehicle.id === vehicleId) &&
          (status === ALL || r.status === status) &&
          matchesSearch(search, r.driver.name, r.driver.matricula, r.vehicle.plate, r.vehicle.prefix, r.originName, r.destinationName),
      ),
    [all, driverId, vehicleId, status, search],
  );
  const summary = useMemo(() => summarizeRoutes(rows), [rows]);
  const totals = useMemo(() => driverTotals(rows), [rows]);
  const today = localIsoToday();

  function changePeriod(next: PeriodKey) {
    if (next !== period) setLoading(true);
    setPeriod(next);
    setDriverId(ALL);
    setVehicleId(ALL);
  }

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Km por rota</h1>
        <p className="mt-1 text-sm text-slate-500">
          Km rodados em cada trecho (ida e volta) informados pelos motoristas no aplicativo, com o dado do motorista e se ele fez o checklist do veículo no dia.
        </p>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
          <p>{error}</p>
          <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={() => { setLoading(true); void load(); }}>Tentar de novo</Button>
        </div>
      )}
      {report?.truncated && (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>O período tem mais de {report.maxRows.toLocaleString('pt-BR')} trechos, e só os primeiros aparecem. Escolha um período menor para ver tudo.</p>
        </div>
      )}

      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        <Select value={period} onValueChange={(v) => changePeriod((v as PeriodKey) || '30d')}>
          <SelectTrigger aria-label="Período" className="h-9 w-full lg:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="Data inicial" value={from} max={to || today} onChange={(e) => { setLoading(true); setFrom(e.target.value); }} className="h-9 w-40" />
            <span className="text-sm text-slate-500">até</span>
            <Input type="date" aria-label="Data final" value={to} min={from} max={today} onChange={(e) => { setLoading(true); setTo(e.target.value); }} className="h-9 w-40" />
          </div>
        )}
        <Select value={driverId} onValueChange={(v) => setDriverId((v as string) || ALL)}>
          <SelectTrigger aria-label="Motorista" className="h-9 w-full lg:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos os motoristas</SelectItem>
            {drivers.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={vehicleId} onValueChange={(v) => setVehicleId((v as string) || ALL)}>
          <SelectTrigger aria-label="Veículo" className="h-9 w-full lg:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos os veículos</SelectItem>
            {vehicles.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(((v as string) || ALL) as 'ALL' | 'OPEN' | 'DONE')}>
          <SelectTrigger aria-label="Situação do trecho" className="h-9 w-full lg:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos os trechos</SelectItem>
            <SelectItem value="DONE">Concluídos</SelectItem>
            <SelectItem value="OPEN">Em andamento</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative w-full lg:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" aria-hidden="true" />
          <Input aria-label="Buscar rotas" placeholder="Buscar motorista, placa ou destino..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 pl-9 text-sm" />
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: 'Km rodados', value: loading || !report ? '—' : formatKm(summary.kmDriven) },
          { label: 'Trechos', value: loading || !report ? '—' : String(summary.legs), hint: !loading && summary.openLegs > 0 ? `${summary.openLegs} em andamento` : '' },
          { label: 'Viagens', value: loading || !report ? '—' : String(summary.trips) },
          { label: 'Motoristas', value: loading || !report ? '—' : String(summary.drivers) },
          { label: 'Dias sem checklist', value: loading || !report ? '—' : String(summary.daysWithoutChecklist), warn: !loading && summary.daysWithoutChecklist > 0 },
        ].map((card) => (
          <Card key={card.label} className="shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-600">{card.label}</p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${card.warn ? 'text-amber-700' : 'text-slate-900'}`}>{card.value}</p>
              {card.hint ? <p className="text-xs text-slate-600">{card.hint}</p> : null}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mb-6 shadow-sm">
        <CardHeader className="flex flex-col gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-slate-800">Por motorista</CardTitle>
          <Button variant="outline" size="sm" disabled={loading || totals.length === 0} onClick={() => downloadCsv(`km-por-motorista-${today}.csv`, driverExportRows(totals))} title="Planilha (.csv) com o total de km de cada motorista">
            <Download className="mr-2 h-4 w-4" />Exportar por motorista
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {totals.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">{loading ? 'Carregando...' : 'Nenhuma rota neste período.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Motorista</TableHead>
                    <TableHead className="hidden md:table-cell">Função e setor</TableHead>
                    <TableHead className="text-right">Viagens</TableHead>
                    <TableHead className="text-right">Km rodados</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Dias com rota</TableHead>
                    <TableHead className="text-right">Dias sem checklist</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {totals.map((d) => (
                    <TableRow key={d.driverId}>
                      <TableCell className="whitespace-normal">
                        <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => setDriverId(d.driverId)}>{d.name}</button>
                        <span className="block text-xs text-slate-500">{[d.matricula && `Matrícula ${d.matricula}`, d.supervisorName && `Supervisor ${d.supervisorName}`].filter(Boolean).join(' · ')}</span>
                      </TableCell>
                      <TableCell className="hidden whitespace-normal text-sm text-slate-700 md:table-cell">{[d.jobTitle, d.departmentName].filter(Boolean).join(' · ') || '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{d.trips}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatKm(d.kmDriven)}</TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{d.daysWithRoute}</TableCell>
                      <TableCell className={`text-right font-semibold tabular-nums ${d.daysWithoutChecklist ? 'text-amber-700' : 'text-slate-400'}`}>{d.daysWithoutChecklist}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="flex flex-col gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-slate-800">Trechos ({loading ? '—' : rows.length})</CardTitle>
          <Button variant="outline" size="sm" disabled={loading || rows.length === 0} onClick={() => downloadCsv(`km-por-rota-${today}.csv`, routeExportRows(rows))} title="Planilha (.csv) de cada trecho, com o motorista completo e o checklist do dia">
            <Download className="mr-2 h-4 w-4" />Exportar trechos
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">{loading ? 'Carregando...' : all.length > 0 ? 'Nenhum trecho para os filtros escolhidos.' : 'Nenhuma rota neste período. Os trechos aparecem quando o motorista registra a saída e a chegada no aplicativo.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Motorista</TableHead>
                    <TableHead className="hidden sm:table-cell">Veículo</TableHead>
                    <TableHead>Rota</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Km saída → chegada</TableHead>
                    <TableHead className="text-right">Km rodados</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Km da viagem</TableHead>
                    <TableHead>Checklist do dia</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-normal tabular-nums">
                        {dayBr(r.day)}
                        <span className="block text-xs text-slate-500">{hhmm(r.startedAt)} → {hhmm(r.endedAt)}</span>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium text-slate-900">{r.driver.name}</span>
                        {r.driver.matricula && <span className="block text-xs text-slate-500">Matrícula {r.driver.matricula}</span>}
                      </TableCell>
                      <TableCell className="hidden whitespace-normal sm:table-cell">{r.vehicle.plate}{r.vehicle.prefix ? <span className="block text-xs text-slate-500">{r.vehicle.prefix}</span> : null}</TableCell>
                      <TableCell className="whitespace-normal">
                        {r.routeLabel}
                        <span className="block text-xs text-slate-500">{r.kind === 'IDA' ? 'Ida' : 'Volta'}</span>
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">{formatKm(r.startKm)} → {r.endKm == null ? '—' : formatKm(r.endKm)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {r.kmDriven == null ? <span className="inline-flex rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">Em andamento</span> : formatKm(r.kmDriven)}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{r.tripKm == null ? '—' : formatKm(r.tripKm)}</TableCell>
                      <TableCell>
                        {r.checklist.done
                          ? <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Sim · {hhmm(r.checklist.at)}</span>
                          : <span className="inline-flex rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">Não fez</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
