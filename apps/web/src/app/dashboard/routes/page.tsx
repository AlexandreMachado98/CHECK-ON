'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Briefcase, CheckCircle2, ChevronDown, Clock, Download, Gauge, Layers, MapPin, MapPinned, Route as RouteIcon, Search, TriangleAlert, Users, X, ClipboardX, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { dayBr, localIsoToday } from '@/lib/electromechanical';
import { matchesSearch } from '@/lib/search';
import { LegEditDialog } from './leg-edit';
import { MergeTripsDialog } from './merge-dialog';
import { buildTimeline, driverExportRows, driverTotals, groupTrips, routeExportRows, summarizeRoutes, type RouteReport, type RouteRow, type RouteTrip, type TimelineItem } from '@/lib/routes';
import { apiErrorMessage } from '@/lib/types';
import { frontExportRows, frontTotals } from '@/lib/routes-front';
import { downloadFrontPdf, frontFileName } from '@/lib/routes-pdf';
import { RoutesByFront } from '@/components/routes-fronts';
import { canManage } from '@/lib/roles';
import { useStoredUser } from '@/lib/use-stored-user';
import { confirmAction, notify } from '@/components/feedback';
import { formatKm } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
type TripStatus = 'ALL' | 'OPEN' | 'DONE';
type View = 'trips' | 'drivers' | 'fronts';
const ALL = 'ALL';
const NONE = 'NONE';
const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '—');

/** Dia e mês abreviado para o "calendário" da linha da viagem. */
function dayTile(day: string) {
  const date = new Date(`${day}T12:00:00`);
  return { d: day.slice(8, 10), m: date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') };
}

/** Km rodados por rota e por motorista: uma linha por viagem, que abre na linha do tempo dos trechos. */
export default function RoutesPage() {
  const user = useStoredUser();
  const manager = canManage(user?.role);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [from, setFrom] = useState(() => `${localIsoToday().slice(0, 8)}01`);
  const [to, setTo] = useState(() => localIsoToday());
  const [report, setReport] = useState<RouteReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [driverId, setDriverId] = useState(ALL);
  const [vehicleId, setVehicleId] = useState(ALL);
  const [frontId, setFrontId] = useState(ALL);
  const [status, setStatus] = useState<TripStatus>(ALL);
  const [view, setView] = useState<View>('trips');
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [editingLeg, setEditingLeg] = useState<RouteRow | null>(null);
  // Unificar viagens duplicadas: o gestor marca as viagens e o sistema junta.
  const [picked, setPicked] = useState<string[]>([]);
  const [merging, setMerging] = useState(false);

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
  const drivers = useMemo(() => [...new Map(all.map((r) => [r.driver.id, r.driver.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const vehicles = useMemo(() => [...new Map(all.map((r) => [r.vehicle.id, r.vehicle.prefix ? `${r.vehicle.plate} · ${r.vehicle.prefix}` : r.vehicle.plate])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const fronts = useMemo(() => [...new Map(all.filter((r) => r.workFront).map((r) => [r.workFront!.id, r.workFront!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const hasUnassigned = useMemo(() => all.some((r) => !r.workFront), [all]);

  // Os filtros agem nos trechos; depois eles são agrupados em viagens (a situação vale para a viagem toda).
  const trips = useMemo(() => {
    const rows = all.filter(
      (r) =>
        (driverId === ALL || r.driver.id === driverId) &&
        (vehicleId === ALL || r.vehicle.id === vehicleId) &&
        (frontId === ALL || (frontId === NONE ? !r.workFront : r.workFront?.id === frontId)) &&
        matchesSearch(search, r.driver.name, r.driver.matricula, r.vehicle.plate, r.vehicle.prefix, r.originName, r.destinationName, r.workFront?.name, r.contract),
    );
    return groupTrips(rows).filter((t) => status === ALL || (status === 'OPEN' ? t.status === 'OPEN' : t.status !== 'OPEN'));
  }, [all, driverId, vehicleId, frontId, search, status]);
  const legs = useMemo(() => trips.flatMap((t) => t.legs), [trips]);
  // Possível duplicada: o mesmo motorista com outra viagem no mesmo dia para o mesmo destino, ou duas abertas ao mesmo tempo.
  const duplicates = useMemo(() => {
    const out = new Set<string>();
    for (const a of trips) {
      for (const b of trips) {
        if (a.tripId >= b.tripId || a.driver.id !== b.driver.id) continue;
        const sameDay = a.day === b.day && a.title === b.title;
        const bothOpen = a.status === 'OPEN' && b.status === 'OPEN';
        if (sameDay || bothOpen) { out.add(a.tripId); out.add(b.tripId); }
      }
    }
    return out;
  }, [trips]);
  const summary = useMemo(() => summarizeRoutes(legs), [legs]);
  const totals = useMemo(() => driverTotals(legs), [legs]);
  const blocks = useMemo(() => frontTotals(legs), [legs]);
  const finishedTrips = trips.filter((t) => t.kmDriven != null).length;
  const average = finishedTrips ? Math.round(summary.kmDriven / finishedTrips) : null;
  const today = localIsoToday();
  const filtered = driverId !== ALL || vehicleId !== ALL || frontId !== ALL || status !== ALL || search.trim() !== '';

  async function removeTrip(trip: RouteTrip) {
    const ok = await confirmAction({
      title: 'Excluir esta viagem?',
      message: `${trip.driver.name} · ${trip.vehicle.plate} · ${dayBr(trip.day)}. Os destinos de ida e volta e os km registrados saem do relatório. O km do veículo não volta atrás. Não tem como desfazer.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/routes/trips/${trip.tripId}`);
      notify('Viagem excluída.', 'success');
      void load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir a viagem.'));
    }
  }

  /** Texto do período e dos filtros que vão no cabeçalho do PDF. */
  function reportContext() {
    const days = legs.map((r) => r.day).sort();
    const label = period === 'custom' ? '' : PERIODS.find((p) => p.key === period)?.label ?? '';
    const range = period === 'custom' ? `${dayBr(from)} a ${dayBr(to)}` : days.length ? `${dayBr(days[0])} a ${dayBr(days[days.length - 1])}` : '';
    const filters = [
      driverId !== ALL && `Motorista: ${all.find((r) => r.driver.id === driverId)?.driver.name ?? ''}`,
      vehicleId !== ALL && `Veículo: ${all.find((r) => r.vehicle.id === vehicleId)?.vehicle.plate ?? ''}`,
      frontId !== ALL && `Frente: ${frontId === NONE ? 'sem frente' : all.find((r) => r.workFront?.id === frontId)?.workFront?.name ?? ''}`,
      status !== ALL && `Situação: ${status === 'OPEN' ? 'em andamento' : 'concluídas'}`,
      search.trim() && `Busca: ${search.trim()}`,
    ].filter(Boolean).join('  ·  ');
    return { companyName: user?.tenantName, generatedBy: user?.name, periodText: [label, range && (label ? `(${range})` : range)].filter(Boolean).join(' '), filtersText: filters };
  }

  async function exportFrontPdf() {
    setPdfBusy(true);
    try {
      await downloadFrontPdf(blocks, reportContext());
    } catch {
      notify('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      setPdfBusy(false);
    }
  }

  function changePeriod(next: PeriodKey) {
    if (next !== period) setLoading(true);
    setPeriod(next);
    setDriverId(ALL);
    setVehicleId(ALL);
    setFrontId(ALL);
  }

  function clearFilters() {
    setDriverId(ALL);
    setVehicleId(ALL);
    setFrontId(ALL);
    setStatus(ALL);
    setSearch('');
  }

  const stats = [
    { label: 'Km rodados', value: formatKm(summary.kmDriven), hint: summary.openLegs ? `${summary.openLegs} destino${summary.openLegs === 1 ? '' : 's'} em andamento` : `${summary.legs} destino${summary.legs === 1 ? '' : 's'}`, icon: Gauge, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Viagens', value: String(trips.length), hint: average != null ? `média de ${formatKm(average)} por viagem` : 'ida e volta', icon: RouteIcon, tone: 'bg-sky-50 text-sky-700' },
    { label: 'Motoristas', value: String(summary.drivers), hint: 'com rota no período', icon: Users, tone: 'bg-violet-50 text-violet-700' },
    { label: 'Dias sem checklist', value: String(summary.daysWithoutChecklist), hint: 'motorista e veículo no dia', icon: summary.daysWithoutChecklist ? ClipboardX : CheckCircle2, tone: summary.daysWithoutChecklist ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Rotas e km</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Km rodados em cada viagem, informados pelos motoristas no aplicativo. Veja por viagem, por frente de trabalho (com as vans usadas em cada uma) ou por motorista, e baixe em PDF ou CSV.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={loading || legs.length === 0} onClick={() => downloadCsv(`km-por-rota-${today}.csv`, routeExportRows(legs))} title="Planilha (.csv) de cada trecho, com o motorista completo, o contrato, a frente e o checklist do dia">
            <Download className="mr-2 h-4 w-4" />Exportar destinos
          </Button>
          <Button variant="outline" size="sm" disabled={loading || blocks.length === 0} onClick={() => downloadCsv(frontFileName('csv'), frontExportRows(blocks))} title="Planilha (.csv) com os registros de km de cada van, agrupados por frente de trabalho">
            <Download className="mr-2 h-4 w-4" />CSV por frente
          </Button>
          <Button size="sm" disabled={loading || blocks.length === 0 || pdfBusy} onClick={exportFrontPdf} title="Relatório em PDF, no layout do CHECK-ON, com o km de cada van em cada frente de trabalho">
            <Download className="mr-2 h-4 w-4" />{pdfBusy ? 'Gerando PDF...' : 'PDF por frente'}
          </Button>
          <Button variant="outline" size="sm" disabled={loading || totals.length === 0} onClick={() => downloadCsv(`km-por-motorista-${today}.csv`, driverExportRows(totals))} title="Planilha (.csv) com o total de km de cada motorista">
            <Download className="mr-2 h-4 w-4" />Exportar por motorista
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
          <p>{error}</p>
          <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={() => { setLoading(true); void load(); }}>Tentar de novo</Button>
        </div>
      )}
      {report?.truncated && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>O período tem mais de {report.maxRows.toLocaleString('pt-BR')} destinos, e só os primeiros aparecem. Escolha um período menor para ver tudo.</p>
        </div>
      )}

      <Card className="shadow-sm">
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Field label="Período">
              <Select value={period} onValueChange={(v) => changePeriod((v as PeriodKey) || '30d')}>
                <SelectTrigger aria-label="Período" className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Motorista">
              <Select value={driverId} onValueChange={(v) => setDriverId((v as string) || ALL)}>
                <SelectTrigger aria-label="Motorista" className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todos os motoristas</SelectItem>
                  {drivers.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Veículo">
              <Select value={vehicleId} onValueChange={(v) => setVehicleId((v as string) || ALL)}>
                <SelectTrigger aria-label="Veículo" className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todos os veículos</SelectItem>
                  {vehicles.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Situação">
              <Select value={status} onValueChange={(v) => setStatus(((v as string) || ALL) as TripStatus)}>
                <SelectTrigger aria-label="Situação da viagem" className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todas as viagens</SelectItem>
                  <SelectItem value="DONE">Concluídas</SelectItem>
                  <SelectItem value="OPEN">Em andamento</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {period === 'custom' && (
              <div className="col-span-2 grid grid-cols-2 gap-3">
                <Field label="De">
                  <Input type="date" aria-label="Data inicial" value={from} max={to || today} onChange={(e) => { setLoading(true); setFrom(e.target.value); }} className="h-9" />
                </Field>
                <Field label="Até">
                  <Input type="date" aria-label="Data final" value={to} min={from} max={today} onChange={(e) => { setLoading(true); setTo(e.target.value); }} className="h-9" />
                </Field>
              </div>
            )}
            {fronts.length > 0 && (
              <Field label="Frente de trabalho">
                <Select value={frontId} onValueChange={(v) => setFrontId((v as string) || ALL)}>
                  <SelectTrigger aria-label="Frente de trabalho" className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todas as frentes</SelectItem>
                    {fronts.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
                    {hasUnassigned && <SelectItem value={NONE}>Sem frente</SelectItem>}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field label="Buscar" className={fronts.length > 0 ? 'col-span-2 lg:col-span-3' : 'col-span-2 lg:col-span-4'}>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <Input aria-label="Buscar rotas" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 pl-9 text-sm" />
              </div>
            </Field>
          </div>
          {filtered && (
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-8 text-slate-600"><X className="mr-1.5 h-3.5 w-3.5" />Limpar filtros</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ label, value, hint, icon: Icon, tone }) => (
          <Card key={label} className="shadow-sm">
            <CardContent className="flex items-start gap-3 p-4">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`} aria-hidden="true"><Icon className="h-5 w-5" /></span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-600">{label}</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums leading-tight text-slate-900">{loading || !report ? '—' : value}</p>
                <p className="mt-0.5 text-xs leading-snug text-slate-500">{loading || !report ? '' : hint}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="space-y-3">
        <div role="tablist" aria-label="Visão" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
          {([['trips', `Viagens${loading ? '' : ` (${trips.length})`}`], ['fronts', `Por frente de trabalho${loading ? '' : ` (${blocks.length})`}`], ['drivers', `Por motorista${loading ? '' : ` (${totals.length})`}`]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${view === key ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'fronts' ? (
          <RoutesByFront blocks={blocks} loading={loading} />
        ) : view === 'trips' ? (
          <Card className="overflow-hidden shadow-sm">
            {loading ? (
              <div className="space-y-px" aria-label="Carregando viagens">
                {[0, 1, 2, 3].map((i) => <div key={i} className="h-[76px] animate-pulse bg-slate-50" />)}
              </div>
            ) : trips.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><MapPinned className="h-6 w-6" aria-hidden="true" /></span>
                <p className="font-medium text-slate-800">{all.length > 0 ? 'Nenhuma viagem para os filtros escolhidos' : 'Nenhuma rota neste período'}</p>
                <p className="mt-1 max-w-sm text-sm text-slate-500">{all.length > 0 ? 'Mude ou limpe os filtros para ver as viagens.' : 'As viagens aparecem quando o motorista registra a saída e a chegada no aplicativo.'}</p>
                {all.length > 0 && <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>Limpar filtros</Button>}
              </div>
            ) : (
              <>
              {manager && picked.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-50/60 px-4 py-2.5 text-sm">
                  <span className="font-medium text-slate-800">{picked.length} {picked.length === 1 ? 'viagem marcada' : 'viagens marcadas'}</span>
                  <Button size="sm" disabled={picked.length < 2} onClick={() => setMerging(true)}>Unificar viagens</Button>
                  <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Desmarcar</Button>
                  {picked.length < 2 && <span className="text-xs text-slate-600">Marque a viagem duplicada também.</span>}
                </div>
              )}
              <ul className="divide-y divide-slate-100">
                {trips.map((trip) => (
                  <TripItem
                    key={trip.tripId}
                    trip={trip}
                    open={!!opened[trip.tripId]}
                    onToggle={() => setOpened((o) => ({ ...o, [trip.tripId]: !o[trip.tripId] }))}
                    onDelete={manager ? () => removeTrip(trip) : undefined}
                    onEditLeg={manager ? setEditingLeg : undefined}
                    duplicate={duplicates.has(trip.tripId)}
                    picked={manager ? picked.includes(trip.tripId) : undefined}
                    onPick={(on) => setPicked((all) => (on ? [...all, trip.tripId] : all.filter((id) => id !== trip.tripId)))}
                  />
                ))}
              </ul>
              </>
            )}
          </Card>
        ) : (
          <Card className="overflow-hidden shadow-sm">
            {totals.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500">{loading ? 'Carregando...' : 'Nenhuma rota neste período.'}</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/60">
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
                          <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => { setDriverId(d.driverId); setView('trips'); }} title="Ver as viagens deste motorista">{d.name}</button>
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
          </Card>
        )}
      </div>
      {merging && <MergeTripsDialog tripIds={picked} onClose={() => setMerging(false)} onDone={() => { setMerging(false); setPicked([]); void load(); }} />}
      {editingLeg && <LegEditDialog leg={editingLeg} onClose={() => setEditingLeg(null)} onSaved={() => { setEditingLeg(null); void load(); }} />}
    </div>
  );
}

function Field({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <p className="text-xs font-medium text-slate-600">{label}</p>
      {children}
    </div>
  );
}

const STATUS_BADGE: Record<RouteTrip['status'], { label: string; cls: string }> = {
  OPEN: { label: 'Em andamento', cls: 'border-sky-200 bg-sky-50 text-sky-800' },
  DONE: { label: 'Concluída', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  NO_RETURN: { label: 'Sem volta', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
};

function Chip({ icon: Icon, children, cls }: { icon: React.ElementType; children: React.ReactNode; cls: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium ${cls}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Uma viagem na lista: o total e os dados do destino. Abre na linha do tempo dos trechos. */
function TripItem({ trip, open, onToggle, onDelete, onEditLeg, duplicate, picked, onPick }: { trip: RouteTrip; open: boolean; onToggle: () => void; onDelete?: () => void; onEditLeg?: (leg: RouteRow) => void; duplicate?: boolean; picked?: boolean; onPick?: (on: boolean) => void }) {
  const tile = dayTile(trip.day);
  const status = STATUS_BADGE[trip.status];
  const panelId = `trip-${trip.tripId}`;
  return (
    <li className="flex items-stretch">
      {picked !== undefined && (
        <label className="flex shrink-0 cursor-pointer items-center pl-4 sm:pl-5" title="Marcar para unificar">
          <input type="checkbox" className="h-4 w-4" checked={picked} onChange={(e) => onPick?.(e.target.checked)} aria-label={`Marcar a viagem ${trip.title} para unificar`} />
        </label>
      )}
      <div className="min-w-0 flex-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:gap-4 sm:px-5 ${open ? 'bg-slate-50' : ''}`}
      >
        <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-slate-200 bg-white leading-none shadow-sm" aria-hidden="true">
          <span className="text-base font-bold tabular-nums text-slate-900">{tile.d}</span>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">{tile.m}</span>
        </span>

        <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
         <span className="block min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <MapPin className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            <span className="truncate font-semibold text-slate-900">{trip.title}</span>
          </span>
          <span className="mt-0.5 block truncate text-sm text-slate-600">
            {trip.driver.name} · {trip.vehicles.map((v) => v.plate).join(' → ')}{trip.vehicles.length === 1 && trip.vehicle.prefix ? ` (${trip.vehicle.prefix})` : ''}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {trip.workFront && <Chip icon={Layers} cls="border-emerald-200 bg-emerald-50 text-emerald-800">{trip.workFront.name}</Chip>}
            {trip.contract && <Chip icon={Briefcase} cls="border-slate-200 bg-white text-slate-600">{trip.contract}</Chip>}
            <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" aria-hidden="true" />{hhmm(trip.startedAt)} → {hhmm(trip.endedAt)}</span>
          </span>
        </span>

         <span className="mt-2.5 flex items-center justify-between gap-2 sm:mt-0 sm:shrink-0 sm:flex-col sm:items-end sm:gap-1.5 sm:text-right">
          <span className="whitespace-nowrap text-lg font-bold tabular-nums leading-none text-slate-900">{trip.kmDriven == null ? '—' : formatKm(trip.kmDriven)}</span>
          {trip.idaKm != null || trip.voltaKm != null ? (
            <span className="hidden text-xs tabular-nums text-slate-500 sm:block">ida {trip.idaKm == null ? '—' : formatKm(trip.idaKm)} · volta {trip.voltaKm == null ? '—' : formatKm(trip.voltaKm)}</span>
          ) : null}
          <span className="flex flex-wrap justify-end gap-1">
            <span className={`rounded-md border px-1.5 py-0.5 text-xs font-semibold ${status.cls}`}>{status.label}</span>
            {duplicate && <span className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-900" title="O mesmo motorista tem outra viagem igual ou aberta ao mesmo tempo. Marque as duas e use Unificar.">Possível duplicada</span>}
            <span className={`rounded-md border px-1.5 py-0.5 text-xs font-semibold ${trip.checklist.done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              {trip.checklist.done ? 'Checklist feito' : 'Sem checklist'}
            </span>
          </span>
        </span>

        </span>
        <ChevronDown className={`mt-3 h-5 w-5 shrink-0 text-slate-400 transition-transform sm:mt-0 sm:self-center ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div id={panelId} className="border-t border-slate-100 bg-slate-50/70 px-4 py-5 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Percurso</p>
              <Timeline items={buildTimeline(trip)} />
              {onEditLeg && (
                <div className="mt-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trechos</p>
                  {trip.legs.map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">{l.kind === 'IDA' ? 'Ida' : 'Volta'} · {l.routeLabel}</p>
                        <p className="text-xs tabular-nums text-slate-500">{l.vehicle.plate} · {formatKm(l.startKm)} → {l.endKm == null ? 'em aberto' : formatKm(l.endKm)}</p>
                        {l.editedByName && <p className="text-xs text-slate-500">Corrigido por {l.editedByName}{l.editNote ? `: ${l.editNote}` : ''}</p>}
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={() => onEditLeg(l)}>{l.endKm == null ? 'Encerrar ou corrigir' : 'Corrigir'}</Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="lg:col-span-2">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Motorista e veículo</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
                <Row label="Motorista" value={trip.driver.name} strong />
                <Row label="Matrícula" value={trip.driver.matricula} />
                <Row label="Função" value={trip.driver.jobTitle} />
                <Row label="Setor" value={trip.driver.departmentName} />
                <Row label="Supervisor" value={trip.driver.supervisorName} />
                <Row label="Admissão" value={trip.driver.admissionDate ? dayBr(trip.driver.admissionDate) : null} />
                <Row label={trip.vehicles.length > 1 ? 'Veículos' : 'Veículo'} value={trip.vehicles.map((v) => `${v.plate}${v.prefix ? ` · ${v.prefix}` : ''}`).join(' → ')} />
                <Row label="Contrato" value={trip.contract} />
                <Row label="Frente" value={trip.workFront?.name ?? null} />
                <dt className="text-slate-500">Checklist do dia</dt>
                <dd>
                  {trip.checklist.done
                    ? <span className="inline-flex items-center gap-1 text-emerald-800"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Feito às {hhmm(trip.checklist.at)}</span>
                    : <span className="inline-flex items-center gap-1 text-amber-800"><ClipboardX className="h-4 w-4" aria-hidden="true" />Não fez neste veículo</span>}
                </dd>
              </dl>
              {onDelete && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3 border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                  onClick={onDelete}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Excluir viagem
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </li>
  );
}

function Row({ label, value, strong }: { label: string; value: string | null | undefined; strong?: boolean }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className={strong ? 'font-semibold text-slate-900' : 'text-slate-800'}>{value || <span className="text-slate-400">—</span>}</dd>
    </>
  );
}

const DOT: Record<Extract<TimelineItem, { type: 'stop' }>['tone'], string> = {
  start: 'bg-brand-600',
  arrive: 'bg-sky-600',
  depart: 'bg-amber-500',
  end: 'bg-brand-800',
  open: 'bg-sky-500 animate-pulse',
};

/** Linha do tempo vertical: pontos (saída, chegada, parada) e a faixa de cada trecho com os km e a duração. */
function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="relative ml-2 border-l-2 border-slate-200 pl-6">
      {items.map((item) => {
        if (item.type === 'stop') {
          return (
            <li key={item.key} className="relative pb-1">
              <span className={`absolute -left-[31px] top-1.5 h-3 w-3 rounded-full ring-4 ring-slate-50 ${DOT[item.tone]}`} aria-hidden="true" />
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-medium text-slate-900">{item.title}</span>
                {item.time && <span className="tabular-nums text-slate-500">{item.time}</span>}
              </p>
              {item.km != null && <p className="text-xs tabular-nums text-slate-500">Km {formatKm(item.km)}</p>}
            </li>
          );
        }
        if (item.type === 'pause') {
          return (
            <li key={item.key} className="py-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><Clock className="h-3 w-3" aria-hidden="true" />{item.text}</span>
            </li>
          );
        }
        return (
          <li key={item.key} className="py-2.5">
            <span className={`inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1 text-xs font-semibold shadow-sm ${item.kind === 'IDA' ? 'border-emerald-200 text-emerald-800' : 'border-sky-200 text-sky-800'}`}>
              {item.kind === 'IDA' ? 'Ida' : 'Volta'}{item.plate ? ` · ${item.plate}` : ''}
              <span className="font-normal text-slate-600">
                {item.open ? 'em andamento' : `${item.km == null ? '—' : formatKm(item.km)}${item.duration ? ` · ${item.duration}` : ''}`}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
