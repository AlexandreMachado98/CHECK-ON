'use client';

import { BulkDeleteBar, SelectBox, useBulkSelection } from '@/components/bulk-delete';
import { ErrorBanner, ClearFilters } from '@/components/page-states';
import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, Download, MessageSquare, Phone, Search, Star, Trash2, X } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage, type Vehicle } from '@/lib/types';
import { FEEDBACK_STATUS, type DrivingFeedbackItem, type DrivingOverview, type FeedbackStatus } from '@/lib/driving';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { confirmAction, notify } from '@/components/feedback';
import { canManage } from '@/lib/roles';
import { useStoredUser } from '@/lib/use-stored-user';
import { Input } from '@/components/ui/input';
import { matchesSearch } from '@/lib/search';
import { csvSafe, downloadCsv } from '@/lib/csv';

const PERIODS = [
  { value: '7', label: 'Últimos 7 dias' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: '365', label: 'Último ano' },
];

function Stars({ value, size = 'h-4 w-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center" role="img" aria-label={`Nota ${String(value).replace('.', ',')} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${size} ${i <= Math.round(value) ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" />
      ))}
    </span>
  );
}

function StatusBadge({ status }: { status: FeedbackStatus }) {
  const info = FEEDBACK_STATUS[status];
  return <span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${info.badge}`}>{info.label}</span>;
}

/** Tratativa do gestor: situação e o que foi feito (obrigatório para "Tratada"). Renderize só aberto. */
function TreatDialog({ item, tags, onClose, onSaved }: { item: DrivingFeedbackItem; tags: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState<FeedbackStatus>(item.status === 'NOVA' ? 'EM_ANALISE' : item.status);
  const [treatment, setTreatment] = useState(item.treatment ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // A API exige o que foi feito (5 caracteres ou mais) para marcar como tratada.
  const tooShort = status === 'TRATADA' && treatment.trim().length < 5;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.patch(`/driving-feedback/${item.id}`, { status, ...(treatment.trim() ? { treatment: treatment.trim() } : {}) });
      notify(status === 'TRATADA' ? 'Avaliação marcada como tratada.' : 'Avaliação atualizada.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a tratativa.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tratar avaliação</DialogTitle>
          <DialogDescription>
            {item.driver?.name ?? 'Motorista não identificado'} · {item.vehicle.plate} · {format(new Date(item.createdAt), "dd/MM/yyyy 'às' HH:mm")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 rounded-lg border bg-slate-50 p-3 text-sm">
          <Stars value={item.rating} />
          {item.tags.length > 0 && <p className="text-slate-700">{item.tags.map((t) => tags[t] ?? t).join(' · ')}</p>}
          {item.comment && <p className="whitespace-pre-line text-slate-800">&ldquo;{item.comment}&rdquo;</p>}
          {item.contact && <p className="text-slate-600">Contato do passageiro: {item.contact}</p>}
        </div>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="treat-status">Situação</Label>
            <Select value={status} onValueChange={(v) => setStatus((v as FeedbackStatus) || 'EM_ANALISE')}>
              <SelectTrigger id="treat-status" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(FEEDBACK_STATUS) as FeedbackStatus[]).map((s) => <SelectItem key={s} value={s}>{FEEDBACK_STATUS[s].label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="treat-text">O que foi feito {status === 'TRATADA' ? '' : '(opcional)'}</Label>
            <textarea
              id="treat-text"
              value={treatment}
              maxLength={2000}
              rows={4}
              onChange={(e) => setTreatment(e.target.value)}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
            {tooShort && <p className="text-xs text-slate-600">Para marcar como tratada, descreva o que foi feito (mínimo de 5 caracteres).</p>}
          </div>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving || tooShort}>{saving ? 'Salvando...' : 'Salvar'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DrivingPage() {
  const [days, setDays] = useState('30');
  const [status, setStatus] = useState('OPEN');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [driver, setDriver] = useState<{ id: string; name: string } | null>(null);
  const [data, setData] = useState<DrivingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [vehicleId, setVehicleId] = useState('ALL');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [treating, setTreating] = useState<DrivingFeedbackItem | null>(null);
  const manager = canManage(useStoredUser()?.role);
  // Média de estrelas (geral e por motorista): só gestor e administrador (a API também esconde dos demais).
  const showAverages = manager;
  // Excluir várias de uma vez (dados de teste): só gestor e administrador.
  const { selected: picked, setSelected: setPicked } = useBulkSelection();

  async function remove(item: DrivingFeedbackItem) {
    const when = format(new Date(item.createdAt), 'dd/MM/yyyy HH:mm');
    const ok = await confirmAction({
      title: 'Excluir esta avaliação?',
      message: `Avaliação de ${item.driver?.name ?? 'motorista não identificado'} em ${when}. Ela sai da nota e dos alertas do motorista. Não tem como desfazer.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/driving-feedback/${item.id}`);
      notify('Avaliação excluída.', 'success');
      void load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir a avaliação.'));
    }
  }

  // Estado só muda quando a resposta chega (nada é regravado na hora em que o efeito roda).
  const load = useCallback(
    () =>
      api
        .get<DrivingOverview>('/driving-feedback', {
          params: { days, ...(status !== 'ALL' ? { status } : {}), ...(alertsOnly ? { alerts: 'true' } : {}), ...(driver ? { driverId: driver.id } : {}), ...(vehicleId !== 'ALL' ? { vehicleId } : {}) },
        })
        .then((res) => {
          setData(res.data);
          setError('');
        })
        .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar as avaliações.')))
        .finally(() => setLoading(false)),
    [days, status, alertsOnly, driver, vehicleId],
  );

  // Depois de excluir várias, a lista recarrega por aqui (a barra não chama o load direto: o React Compiler não preserva a memorização).
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => { void load(); }, [load, reloadKey]);
  // Veículos para o filtro; se não carregar, o filtro some e a tela segue funcionando.
  useEffect(() => {
    api.get<Vehicle[]>('/vehicles').then((res) => setVehicles(res.data.filter((v) => v.isActive))).catch(() => setVehicles([]));
  }, []);

  const summary = data?.summary;
  const tags = data?.tags ?? {};
  // Pontos positivos em verde, de atenção em vermelho (API antiga: todos de atenção).
  const positiveTags = new Set(data?.tagGroups?.positive ?? []);
  // Busca na lista já carregada (placa, prefixo, motorista e comentário).
  const items = (data?.items ?? []).filter((i) => matchesSearch(search, i.vehicle.plate, i.vehicle.prefix, i.driver?.name, i.comment));

  function exportCsv() {
    downloadCsv(`avaliacoes-motorista-${format(new Date(), 'yyyy-MM-dd')}.csv`, [
      ['Data', 'Motorista', 'Veículo', 'Nota', 'Alerta', 'Situação', 'Pontos', 'Comentário', 'Contato', 'Tratativa'],
      ...items.map((i) => [
        format(new Date(i.createdAt), 'dd/MM/yyyy HH:mm'),
        i.driver?.name ?? 'Motorista não identificado',
        [i.vehicle.prefix, i.vehicle.plate].filter(Boolean).join(' · '),
        String(i.rating),
        i.alert ? 'Sim' : 'Não',
        FEEDBACK_STATUS[i.status].label,
        i.tags.map((t) => tags[t] ?? t).join(' | '),
        csvSafe(i.comment),
        csvSafe(i.contact),
        csvSafe(i.treatment),
      ]),
    ]);
  }

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Como estou dirigindo</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Avaliações dos passageiros pelo QR Code de dentro do veículo. O motorista é identificado pela inspeção do dia.</p>
        </div>
        <Select value={days} onValueChange={(v) => setDays((v as string) || '30')}>
          <SelectTrigger aria-label="Período" className="w-full sm:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => { setLoading(true); void load(); }} />}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <p className="text-sm font-medium text-slate-600">Avaliações no período</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{loading || !summary ? '—' : summary.count}</p>
          </CardContent>
        </Card>
        {showAverages && <Card className="shadow-sm">
          <CardContent className="p-4">
            <p className="text-sm font-medium text-slate-600">Nota média</p>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900">{loading || !summary || !summary.count || summary.average == null ? '—' : summary.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</span>
              {summary && summary.count > 0 && summary.average != null && <Stars value={summary.average} />}
            </div>
          </CardContent>
        </Card>}
        <button type="button" onClick={() => { setAlertsOnly(true); setStatus('OPEN'); }} className="text-left">
          <Card className={`h-full shadow-sm transition-colors hover:border-rose-300 ${summary?.openAlerts ? 'border-rose-200 bg-rose-50' : ''}`}>
            <CardContent className="p-4">
              <p className="flex items-center text-sm font-medium text-slate-600"><AlertTriangle className="mr-1.5 h-4 w-4 text-rose-600" aria-hidden="true" /> Alertas para tratar</p>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${summary?.openAlerts ? 'text-rose-700' : 'text-slate-900'}`}>{loading || !summary ? '—' : summary.openAlerts}</p>
              <p className="text-xs text-slate-700">Nota 1 ou 2, ou celular ao volante (todos os períodos)</p>
            </CardContent>
          </Card>
        </button>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        {showAverages && <Card className="shadow-sm xl:col-span-2">
          <CardHeader className="border-b"><CardTitle className="text-base font-semibold text-slate-800">Motoristas</CardTitle></CardHeader>
          <CardContent className="p-0">
            {!data?.drivers.length ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500">{loading ? 'Carregando...' : 'Nenhuma avaliação no período.'}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Motorista</TableHead>
                    <TableHead className="text-right">Média</TableHead>
                    <TableHead className="text-right">Alertas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.drivers.map((d) => (
                    <TableRow key={d.driverId ?? 'none'}>
                      <TableCell className="whitespace-normal">
                        <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => setDriver({ id: d.driverId ?? 'none', name: d.name })}>
                          {d.name}
                        </button>
                        <span className="block text-xs text-slate-500">{[d.matricula && `Matrícula ${d.matricula}`, `${d.count} ${d.count === 1 ? 'avaliação' : 'avaliações'}`].filter(Boolean).join(' · ')}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="font-semibold tabular-nums">{d.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</span>
                        <span className="block"><Stars value={d.average} size="h-3 w-3" /></span>
                      </TableCell>
                      <TableCell className={`text-right font-semibold tabular-nums ${d.openAlerts ? 'text-rose-700' : 'text-slate-400'}`}>{d.openAlerts}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>}

        <Card className={`shadow-sm ${showAverages ? 'xl:col-span-3' : 'xl:col-span-5'}`}>
          <CardHeader className="flex flex-col gap-3 border-b sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="shrink-0 text-base font-semibold text-slate-800">Avaliações{!loading && data ? <span className="ml-1 font-normal text-slate-500">({items.length}{status === 'OPEN' ? ' abertas' : status === 'TRATADA' ? ' tratadas' : ''})</span> : null}</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <Input aria-label="Buscar avaliações" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-56 pl-9 text-sm" />
              </div>
            <ClearFilters active={!!search.trim() || status !== 'OPEN' || vehicleId !== 'ALL' || !!driver} onClear={() => { setSearch(''); setStatus('OPEN'); setVehicleId('ALL'); setDriver(null); }} />
              <Button variant="outline" size="sm" disabled={loading || items.length === 0} onClick={exportCsv} title="Planilha (.csv) das avaliações desta lista">
                <Download className="mr-2 h-4 w-4" />Exportar ({items.length})
              </Button>
              {driver && (
                <span className="inline-flex items-center rounded-md border bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800">
                  {driver.name}
                  <button type="button" onClick={() => setDriver(null)} className="ml-1 rounded p-0.5 hover:bg-slate-200" aria-label={`Tirar o filtro de ${driver.name}`}><X className="h-3 w-3" /></button>
                </span>
              )}
              {vehicles.length > 0 && (
                <Select value={vehicleId} onValueChange={(v) => setVehicleId((v as string) || 'ALL')}>
                  <SelectTrigger aria-label="Veículo" className="h-9 w-44 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os veículos</SelectItem>
                    {vehicles.map((v) => <SelectItem key={v.id} value={v.id}>{v.prefix ? `${v.plate} · ${v.prefix}` : v.plate}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-rose-700" checked={alertsOnly} onChange={(e) => setAlertsOnly(e.target.checked)} /> Só alertas
              </label>
              <Select value={status} onValueChange={(v) => setStatus((v as string) || 'OPEN')}>
                <SelectTrigger aria-label="Situação" className="h-9 w-40 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">Abertas</SelectItem>
                  <SelectItem value="TRATADA">Tratadas</SelectItem>
                  <SelectItem value="ALL">Todas</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {!items.length ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                {loading ? 'Carregando...' : search && data?.items.length ? 'Nenhuma avaliação para a busca.'
                  : status === 'OPEN' && !alertsOnly && !driver && vehicleId === 'ALL' && (summary?.count ?? 0) > 0
                    ? <>
                        <p>Nenhuma avaliação aberta: {summary!.count === 1 ? 'a avaliação do período já foi tratada' : `as ${summary!.count} avaliações do período já foram tratadas`}.</p>
                        <button type="button" className="mt-2 text-sm font-medium text-sky-700 underline" onClick={() => setStatus('ALL')}>Ver todas</button>
                      </>
                    : <>
                        <p>Nenhuma avaliação com estes filtros.</p>
                        {(summary?.count ?? 0) > 0 && <button type="button" className="mt-2 text-sm font-medium text-sky-700 underline" onClick={() => { setSearch(''); setStatus('ALL'); setVehicleId('ALL'); setDriver(null); setAlertsOnly(false); }}>Ver todas do período</button>}
                      </>}
              </div>
            ) : (
              <>
              {manager && (
                <BulkDeleteBar
                  visibleIds={items.map((i) => i.id)}
                  selected={picked}
                  setSelected={setPicked}
                  endpoint="/driving-feedback/bulk-delete"
                  noun={{ one: 'avaliação', many: 'avaliações' }}
                  warning="Elas saem da nota e dos alertas dos motoristas."
                  onDone={() => setReloadKey((k) => k + 1)}
                />
              )}
              <ul className="divide-y">
                {items.map((item) => (
                  <li key={item.id} className={`flex flex-col gap-2 p-4 sm:flex-row ${item.alert && item.status !== 'TRATADA' ? 'bg-rose-50/50' : ''}`}>
                    {manager && <SelectBox id={item.id} selected={picked} setSelected={setPicked} label={`Marcar avaliação de ${format(new Date(item.createdAt), 'dd/MM HH:mm')}`} />}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Stars value={item.rating} />
                        <StatusBadge status={item.status} />
                        {item.alert && <span className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800"><AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" /> Alerta</span>}
                      </div>
                      <p className="text-sm font-medium text-slate-900">
                        {item.driver?.name ?? 'Motorista não identificado'} <span className="font-normal text-slate-500">· {item.vehicle.prefix ? `${item.vehicle.prefix} · ` : ''}{item.vehicle.plate}</span>
                      </p>
                      <p className="text-xs text-slate-500">{format(new Date(item.createdAt), "dd/MM/yyyy 'às' HH:mm")}</p>
                      {item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.tags.map((t) => (
                            <span key={t} className={`rounded px-1.5 py-0.5 text-xs ${positiveTags.has(t) ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
                              {positiveTags.has(t) ? '+ ' : '! '}{tags[t] ?? t}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.comment && <p className="flex items-start gap-1.5 whitespace-pre-line text-sm text-slate-800"><MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />{item.comment}</p>}
                      {item.contact && <p className="flex items-center gap-1.5 text-xs text-slate-600"><Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />{item.contact}</p>}
                      {item.treatment && (
                        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs text-emerald-900">
                          <strong>Tratativa:</strong> {item.treatment}
                          {item.treatedByName && <span className="text-emerald-800"> · {item.treatedByName}{item.treatedAt ? ` em ${format(new Date(item.treatedAt), 'dd/MM/yyyy')}` : ''}</span>}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-start gap-2 sm:flex-col">
                      {/* Alerta aberto pede tratativa; avaliação boa ou já tratada só se consulta (ou anota). */}
                      {item.alert && item.status !== 'TRATADA' ? (
                        <Button size="sm" onClick={() => setTreating(item)} aria-label={`Tratar avaliação de ${item.driver?.name ?? 'motorista não identificado'} em ${format(new Date(item.createdAt), 'dd/MM HH:mm')}`}>Tratar</Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setTreating(item)} aria-label={`Detalhes da avaliação de ${item.driver?.name ?? 'motorista não identificado'} em ${format(new Date(item.createdAt), 'dd/MM HH:mm')}`}>Detalhes</Button>
                      )}
                      {manager && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                          aria-label={`Excluir avaliação de ${item.driver?.name ?? 'motorista não identificado'}`}
                          onClick={() => remove(item)}
                        >
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Excluir
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {treating && <TreatDialog item={treating} tags={tags} onClose={() => setTreating(null)} onSaved={load} />}
    </>
  );
}
