'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { FileSpreadsheet, FileText, Search } from 'lucide-react';
import api from '@/lib/api';
import { STATUS_LABEL, calibrationState, count, filterReport, isOccurrence, needsDecision, resultText, type BreathDevice, type BreathReport, type BreathState, type BreathTest, type BreathToday } from '@/lib/breath';
import { downloadBreathExcel } from '@/lib/breath-excel';
import { downloadBreathPdf } from '@/lib/breath-pdf';
import { dayBr, localIsoToday } from '@/lib/electromechanical';
import { canManage } from '@/lib/roles';
import { apiErrorMessage } from '@/lib/types';
import { useStoredUser } from '@/lib/use-stored-user';
import { notify } from '@/components/feedback';
import { KpiStrip, PageHeader, ROW_EDGE, Segmented } from '@/components/ops';
import { ClearFilters, ErrorBanner } from '@/components/page-states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DevicesCard } from './devices-card';
import { StatusBadge } from './status-badge';
import { TestDialog } from './test-dialog';

type Tab = 'TODAY' | 'HISTORY' | 'DEVICES';
const PERIODS: Record<string, string> = { '7d': 'Últimos 7 dias', '30d': 'Últimos 30 dias', '90d': 'Últimos 90 dias', '12m': 'Últimos 12 meses', custom: 'Escolher datas' };
const ALL = 'ALL';
const NO_FILTERS = { search: '', status: '', contract: '', device: '' };
const STATE: Record<BreathState, { label: string; tone: string; edge: keyof typeof ROW_EDGE }> = {
  OK: { label: 'Liberado', tone: 'border-emerald-200 bg-emerald-50 text-emerald-700', edge: 'ok' },
  PENDENTE: { label: 'Falta o teste', tone: 'border-amber-200 bg-amber-50 text-amber-800', edge: 'warn' },
  BLOQUEADO: { label: 'Não pode dirigir', tone: 'border-rose-200 bg-rose-50 text-rose-700', edge: 'bad' },
};
const hour = (iso: string) => format(new Date(iso), 'HH:mm');

/** Filtro com "todos" como primeira opção; vazio = sem filtro. */
function Filter({ label, all, value, options, onChange }: { label: string; all: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  const text = (v: string) => (v === ALL ? all : options.find(([key]) => key === v)?.[1] ?? all);
  return (
    <Select value={value || ALL} onValueChange={(v) => onChange(!v || v === ALL ? '' : v)}>
      <SelectTrigger aria-label={label} className="h-9 w-full sm:w-48"><SelectValue>{text}</SelectValue></SelectTrigger>
      <SelectContent><SelectItem value={ALL}>{all}</SelectItem>{options.map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** Bafômetro: situação de hoje, histórico com planilha e PDF, e os aparelhos da empresa. */
export default function BreathPage() {
  const user = useStoredUser();
  const manager = canManage(user?.role);
  const [tab, setTab] = useState<Tab>('TODAY');
  const [today, setToday] = useState<BreathToday | null>(null);
  const [report, setReport] = useState<BreathReport | null>(null);
  const [devices, setDevices] = useState<BreathDevice[]>([]);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState('30d');
  const [from, setFrom] = useState(() => `${localIsoToday().slice(0, 8)}01`);
  const [to, setTo] = useState(() => localIsoToday());
  const [filters, setFilters] = useState(NO_FILTERS);
  const [open, setOpen] = useState<BreathTest | null>(null);
  const [busy, setBusy] = useState(false);
  const datesOk = period !== 'custom' || (!!from && !!to && from <= to);

  const fail = useCallback((err: unknown) => setError(apiErrorMessage(err, 'Não foi possível carregar o bafômetro.')), []);
  const loadDevices = useCallback(() => api.get<BreathDevice[]>('/breath-devices').then((res) => setDevices(res.data)).catch(fail), [fail]);
  const loadToday = useCallback(() => api.get<BreathToday>('/breath-tests/today').then((res) => { setToday(res.data); setError(''); }).catch(fail), [fail]);
  const loadReport = useCallback(
    () => (datesOk ? api.get<BreathReport>('/breath-tests', { params: period === 'custom' ? { from, to } : { period } }).then((res) => { setReport(res.data); setError(''); }).catch(fail) : Promise.resolve()),
    [period, from, to, datesOk, fail],
  );
  useEffect(() => { void loadDevices(); void loadToday(); }, [loadDevices, loadToday]);
  useEffect(() => { void loadReport(); }, [loadReport]);
  // A tela costuma ficar aberta na sala da operação: a situação de hoje se atualiza sozinha.
  useEffect(() => {
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void loadToday(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadToday]);

  const shown = useMemo(() => (report ? filterReport(report, filters) : { tests: [], departures: [] }), [report, filters]);
  const contracts = useMemo(() => [...new Set([...(report?.tests ?? []), ...(report?.departures ?? [])].flatMap((t) => t.contracts))].sort((a, b) => a.localeCompare(b)), [report]);
  const settings = today?.settings ?? report?.settings;
  const states = (state: BreathState) => (today?.items ?? []).filter((i) => i.state === state).length;
  const calibration = devices.filter((d) => d.isActive && ['VENCIDA', 'BREVE'].includes(calibrationState(d.calibrationExpiresAt, localIsoToday())));
  const filtered = Object.values(filters).some(Boolean);
  const set = (key: keyof typeof NO_FILTERS) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));

  async function exportAs(kind: 'xlsx' | 'pdf') {
    setBusy(true);
    try {
      const context = {
        companyName: user?.tenantName,
        generatedBy: user?.name,
        periodText: period === 'custom' ? `${dayBr(from)} a ${dayBr(to)}` : PERIODS[period],
        filtersText: [
          filters.contract && `Contrato: ${filters.contract}`,
          filters.status && `Situação: ${filters.status === 'DECIDIR' ? 'Espera decisão' : STATUS_LABEL[filters.status as BreathTest['status']]}`,
          filters.device && `Aparelho: ${devices.find((d) => d.id === filters.device)?.label ?? ''}`,
          filters.search && `Busca: ${filters.search}`,
        ].filter(Boolean).join(' · '),
        truncatedAt: report?.truncated ? report.maxRows : null,
      };
      if (kind === 'xlsx') await downloadBreathExcel(shown.tests, shown.departures, devices, context);
      else await downloadBreathPdf(shown.tests, shown.departures, context);
    } catch {
      notify('Não foi possível gerar o arquivo. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bafômetro"
        subtitle="Teste do início do turno, registrado pelo motorista no aplicativo."
        actions={tab === 'HISTORY' && (
          <>
            <Button variant="outline" size="sm" disabled={busy || !report} onClick={() => exportAs('pdf')}><FileText className="mr-2 h-4 w-4" />Relatório PDF</Button>
            <Button size="sm" disabled={busy || !report} onClick={() => exportAs('xlsx')}><FileSpreadsheet className="mr-2 h-4 w-4" />Baixar planilha</Button>
          </>
        )}
      />
      {error && <ErrorBanner message={error} onRetry={() => { void loadToday(); void loadReport(); void loadDevices(); }} />}
      {settings && !settings.enabled && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          O bafômetro está desligado: o aplicativo ainda não pede o teste. {user?.role === 'ADMIN_EMPRESA' || user?.role === 'SUPER_ADMIN' ? <Link href="/dashboard/settings?aba=preferencias" className="font-semibold underline">Ligue em Configurações, aba Preferências</Link> : 'Peça ao administrador da empresa para ligar em Configurações, aba Preferências.'}
        </p>
      )}
      {settings?.enabled && calibration.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Calibração vencida ou vencendo em até 30 dias: {calibration.map((d) => `${d.label} (${dayBr(d.calibrationExpiresAt!)})`).join(', ')}.
        </p>
      )}

      <Segmented<Tab> label="Seções do bafômetro" value={tab} onChange={setTab} options={[{ value: 'TODAY', label: 'Hoje' }, { value: 'HISTORY', label: 'Histórico' }, { value: 'DEVICES', label: 'Aparelhos', count: devices.length }]} />

      {tab === 'TODAY' && (
        <>
          <KpiStrip items={[
            { key: 'ok', label: 'Liberados', value: states('OK'), tone: 'ok', ratio: states('OK') / Math.max(1, today?.items.length ?? 0) },
            { key: 'pending', label: 'Falta o teste', value: states('PENDENTE'), tone: states('PENDENTE') ? 'warn' : 'neutral', ratio: states('PENDENTE') / Math.max(1, today?.items.length ?? 0) },
            { key: 'blocked', label: 'Não podem dirigir', value: states('BLOQUEADO'), tone: states('BLOQUEADO') ? 'bad' : 'neutral', ratio: states('BLOQUEADO') / Math.max(1, today?.items.length ?? 0) },
          ]} />
          <Card className="shadow-sm">
            <CardContent className="p-0">
              {!today ? <p className="p-8 text-center text-sm text-slate-500">Carregando...</p> : today.items.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">Ninguém na escala de hoje, em rota ou com teste registrado.</p>
              ) : (
                <Table>
                  <TableHeader className="bg-slate-50/50"><TableRow><TableHead>Motorista</TableHead><TableHead>Situação</TableHead><TableHead>Turno</TableHead><TableHead>Último registro</TableHead><TableHead>Saiu para rota</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {today.items.map((i) => (
                      <TableRow key={i.driver.id} className={ROW_EDGE[STATE[i.state].edge]}>
                        <TableCell className="font-medium text-slate-900">{i.driver.name}<div className="text-xs font-normal text-slate-500">{i.driver.matricula}</div></TableCell>
                        <TableCell><Badge variant="secondary" className={STATE[i.state].tone}>{STATE[i.state].label}</Badge></TableCell>
                        <TableCell>{i.shiftStart ?? '—'}</TableCell>
                        <TableCell>{i.last ? <Button variant="link" className="h-auto p-0 text-left" aria-label={`Ver o teste de ${i.driver.name}`} onClick={() => setOpen(i.last)}>{format(new Date(i.last.testedAt), 'dd/MM HH:mm')} · {resultText(i.last)}{needsDecision(i.last) ? ' · decidir' : ''}</Button> : '—'}</TableCell>
                        <TableCell className={i.departedAt && i.state !== 'OK' ? 'font-semibold text-rose-700' : ''}>{i.departedAt ? hour(i.departedAt) : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'HISTORY' && (
        <>
          <KpiStrip items={[
            { key: 'all', label: 'Registros', value: shown.tests.length },
            { key: 'over', label: 'Acima do limite', value: count(shown.tests, 'ACIMA'), tone: count(shown.tests, 'ACIMA') ? 'bad' : 'neutral' },
            { key: 'decide', label: 'Esperam decisão', value: shown.tests.filter(needsDecision).length, tone: shown.tests.some(needsDecision) ? 'warn' : 'neutral' },
            { key: 'dep', label: 'Saídas sem teste ou liberação', value: filters.status || filters.device ? '—' : shown.departures.length, tone: shown.departures.length ? 'warn' : 'neutral' },
          ]} />
          <Card className="shadow-sm">
            <CardHeader className="flex flex-row flex-wrap items-center gap-2 border-b">
              <Select value={period} onValueChange={(v) => v && setPeriod(v)}>
                <SelectTrigger aria-label="Período" className="h-9 w-full sm:w-44"><SelectValue>{(v: string) => PERIODS[v]}</SelectValue></SelectTrigger>
                <SelectContent>{Object.entries(PERIODS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent>
              </Select>
              {period === 'custom' && (
                <>
                  <Input type="date" aria-label="De" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
                  <Input type="date" aria-label="Até" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
                </>
              )}
              <Filter label="Situação" all="Todas as situações" value={filters.status} onChange={set('status')} options={[...Object.entries(STATUS_LABEL), ['DECIDIR', 'Espera decisão']]} />
              {contracts.length > 1 && <Filter label="Contrato" all="Todos os contratos" value={filters.contract} onChange={set('contract')} options={contracts.map((c) => [c, c])} />}
              {devices.length > 1 && <Filter label="Aparelho" all="Todos os aparelhos" value={filters.device} onChange={set('device')} options={devices.map((d) => [d.id, d.label])} />}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <Input aria-label="Buscar motorista" placeholder="Motorista ou matrícula" value={filters.search} onChange={(e) => set('search')(e.target.value)} className="h-9 w-full pl-8 text-sm sm:w-56" />
              </div>
              <ClearFilters active={filtered} onClear={() => setFilters(NO_FILTERS)} />
            </CardHeader>
            <CardContent className="p-0">
              {report?.truncated && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">Só os {report.maxRows.toLocaleString('pt-BR')} registros mais recentes aparecem. Escolha um período menor.</p>}
              {!report ? <p className="p-8 text-center text-sm text-slate-500">Carregando...</p> : shown.tests.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">Nenhum teste {filtered ? 'para os filtros escolhidos' : 'neste período'}.</p>
              ) : (
                <Table>
                  <TableHeader className="bg-slate-50/50"><TableRow><TableHead>Data</TableHead><TableHead>Motorista</TableHead><TableHead>Resultado</TableHead><TableHead>Situação</TableHead><TableHead className="hidden lg:table-cell">Aparelho</TableHead><TableHead className="text-right">Detalhe</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {shown.tests.map((t) => (
                      <TableRow key={t.id} className={ROW_EDGE[t.status === 'ACIMA' ? 'bad' : isOccurrence(t) ? 'warn' : 'none']}>
                        <TableCell className="whitespace-nowrap">{format(new Date(t.testedAt), 'dd/MM/yyyy HH:mm')}</TableCell>
                        <TableCell className="font-medium text-slate-900">{t.driver.name}<div className="text-xs font-normal text-slate-500">{t.contracts.join(', ')}</div></TableCell>
                        <TableCell className="tabular-nums">{resultText(t)}{t.originalResult != null && <div className="text-xs text-amber-700">Corrigido</div>}</TableCell>
                        <TableCell><StatusBadge test={t} /></TableCell>
                        <TableCell className="hidden text-slate-600 lg:table-cell">{t.device?.label ?? '—'}{t.calibrationExpired && <div className="text-xs text-amber-700">Calibração vencida</div>}</TableCell>
                        <TableCell className="text-right"><Button variant="outline" size="sm" aria-label={`Ver o teste de ${t.driver.name}`} onClick={() => setOpen(t)}>{manager && needsDecision(t) ? 'Decidir' : 'Ver'}</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          {shown.departures.length > 0 && (
            <Card className="shadow-sm">
              <CardHeader className="border-b"><p className="text-sm font-semibold text-slate-900">Saídas para rota sem teste ou liberação</p></CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader className="bg-slate-50/50"><TableRow><TableHead>Saída</TableHead><TableHead>Motorista</TableHead><TableHead>Veículo</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {shown.departures.map((d) => (
                      <TableRow key={d.id} className={ROW_EDGE[d.state === 'BLOQUEADO' ? 'bad' : 'warn']}>
                        <TableCell className="whitespace-nowrap">{format(new Date(d.startedAt), 'dd/MM/yyyy HH:mm')}</TableCell>
                        <TableCell className="font-medium text-slate-900">{d.driver.name}</TableCell>
                        <TableCell>{d.vehicle.plate}{d.vehicle.prefix ? ` · ${d.vehicle.prefix}` : ''}</TableCell>
                        <TableCell>{d.state === 'BLOQUEADO' ? 'Sem liberação' : 'Sem teste válido'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {tab === 'DEVICES' && <DevicesCard devices={devices} manager={manager} onChanged={loadDevices} />}
      {open && <TestDialog key={open.id} test={open} manager={manager} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void loadToday(); void loadReport(); }} />}
    </div>
  );
}
