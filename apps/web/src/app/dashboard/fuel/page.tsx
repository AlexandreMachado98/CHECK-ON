'use client';

import { ClearFilters, ErrorBanner } from '@/components/page-states';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Camera, Download, Search } from 'lucide-react';
import api from '@/lib/api';
import { downloadSheet } from '@/lib/excel-kit';
import { localIsoToday } from '@/lib/electromechanical';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { KpiStrip, PageHeader, ROW_EDGE } from '@/components/ops';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const PERIODS = [
  { key: '7d', label: 'Últimos 7 dias' },
  { key: '30d', label: 'Últimos 30 dias' },
  { key: '90d', label: 'Últimos 90 dias' },
  { key: '12m', label: 'Últimos 12 meses' },
  { key: 'custom', label: 'Escolher datas' },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];

const FUEL_LABEL: Record<string, string> = { DIESEL: 'Diesel', DIESEL_S10: 'Diesel S10', GASOLINA: 'Gasolina', ETANOL: 'Etanol', GNV: 'GNV', ARLA: 'Arla 32' };

interface FuelVehicle { id: string; plate: string; prefix: string | null; model: string | null }
interface FuelRecordRow {
  id: string;
  filledAt: string;
  vehicle: FuelVehicle;
  driver: { id: string; name: string };
  odometerKm: number;
  liters: number;
  totalCost: number | null;
  pricePerLiter: number | null;
  fuelType: string | null;
  station: string | null;
  fullTank: boolean;
  photoUrl: string | null;
  kmDriven: number | null;
  kmPerLiter: number | null;
}
interface FuelReport {
  records: FuelRecordRow[];
  vehicles: { vehicle: FuelVehicle; count: number; liters: number; totalCost: number; kmPerLiter: number | null }[];
  totals: { count: number; liters: number; totalCost: number };
}

const num = (n: number, digits = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const money = (n: number | null) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
/** Preço por litro fora de R$ 2 a R$ 15: provável valor ou litros digitados errado. */
const needsCheck = (r: { pricePerLiter: number | null }) => r.pricePerLiter != null && (r.pricePerLiter < 2 || r.pricePerLiter > 15);
const vehicleLabel = (v: FuelVehicle) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

/** Abastecimentos registrados pelos motoristas no app: litros, valor, km do painel e o consumo (km/l). */
export default function FuelPage() {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [from, setFrom] = useState(() => `${localIsoToday().slice(0, 8)}01`);
  const [to, setTo] = useState(() => localIsoToday());
  const [report, setReport] = useState<FuelReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const datesOk = period !== 'custom' || (!!from && !!to && from <= to);

  const load = useCallback(() => {
    if (!datesOk) return Promise.resolve();
    return api
      .get<FuelReport>('/fuel-records', { params: period === 'custom' ? { from, to } : { period } })
      .then((res) => {
        setReport(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar os abastecimentos.')))
      .finally(() => setLoading(false));
  }, [period, from, to, datesOk]);

  useEffect(() => { void load(); }, [load]);

  const [onlyCheck, setOnlyCheck] = useState(false);
  const checkCount = useMemo(() => (report?.records ?? []).filter(needsCheck).length, [report]);
  const records = useMemo(
    () => (report?.records ?? []).filter((r) => (!onlyCheck || needsCheck(r)) && matchesSearch(search, r.vehicle.plate, r.vehicle.prefix, r.driver.name, r.station)),
    [report, search, onlyCheck],
  );
  const average = useMemo(() => {
    const measured = (report?.vehicles ?? []).filter((v) => v.kmPerLiter != null);
    return measured.length ? measured.reduce((sum, v) => sum + (v.kmPerLiter ?? 0), 0) / measured.length : null;
  }, [report]);

  function exportCsv() {
    void downloadSheet('Abastecimentos', `abastecimentos-${localIsoToday()}.xlsx`, [
      ['Data', 'Veículo', 'Motorista', 'Km do painel', 'Litros', 'Valor (R$)', 'R$/litro', 'Combustível', 'Posto', 'Tanque cheio', 'Km rodados', 'Km/l'],
      ...records.map((r) => [
        format(new Date(r.filledAt), 'dd/MM/yyyy HH:mm'),
        vehicleLabel(r.vehicle),
        r.driver.name,
        String(r.odometerKm),
        num(r.liters),
        r.totalCost == null ? '' : num(r.totalCost),
        r.pricePerLiter == null ? '' : num(r.pricePerLiter),
        r.fuelType ? FUEL_LABEL[r.fuelType] ?? r.fuelType : '',
        r.station ?? '',
        r.fullTank ? 'Sim' : 'Não',
        r.kmDriven == null ? '' : String(r.kmDriven),
        r.kmPerLiter == null ? '' : num(r.kmPerLiter),
      ]),
    ]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Abastecimentos"
        subtitle="Registrados pelos motoristas no aplicativo, com a foto do cupom. O consumo (km/l) sai entre dois tanques cheios do mesmo veículo."
        actions={<Button variant="outline" size="sm" onClick={exportCsv} disabled={!records.length}><Download className="mr-2 h-4 w-4" aria-hidden="true" />Exportar Excel</Button>}
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
          <SelectTrigger className="sm:w-52" aria-label="Período"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
        {period === 'custom' && (
          <div className="flex gap-2">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="De" />
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Até" />
          </div>
        )}
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <Input className="pl-8" aria-label="Placa, motorista ou posto" placeholder="Placa, motorista ou posto" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {!datesOk && <p className="text-sm text-amber-800">Escolha a data inicial e a final (a inicial antes da final).</p>}

      <KpiStrip items={[
        { key: 'l', label: 'Litros no período', value: report ? num(report.totals.liters) : '—', sub: `${report?.totals.count ?? 0} ${report?.totals.count === 1 ? 'abastecimento' : 'abastecimentos'}` },
        { key: 'g', label: 'Gasto no período', value: report ? money(report.totals.totalCost) : '—', sub: report && report.totals.liters > 0 ? `${money(report.totals.totalCost / report.totals.liters)}/litro` : '' },
        { key: 'c', label: 'Consumo médio da frota', value: average != null ? `${num(average)} km/l` : '—', sub: 'veículos medidos', title: 'Média dos veículos com consumo medido (entre dois tanques cheios)' },
        { key: 'x', label: 'Para conferir', value: String(checkCount), sub: checkCount ? (onlyCheck ? 'mostrando só estes' : 'preço/litro fora do normal') : 'tudo normal', title: 'Preço por litro fora de R$ 2 a R$ 15: provável valor ou litros digitados errado. Clique para filtrar.', tone: checkCount ? 'warn' : 'ok', active: onlyCheck, onClick: checkCount ? () => setOnlyCheck((o) => !o) : undefined },
      ]} />

      {!!report?.vehicles.length && (
        <Card>
          <CardContent className="p-0">
            <h2 className="border-b px-4 py-3 text-sm font-semibold text-slate-800">Por veículo</h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Veículo</TableHead><TableHead className="text-right">Abastecimentos</TableHead><TableHead className="text-right">Litros</TableHead><TableHead className="text-right">Gasto</TableHead><TableHead className="text-right">Consumo</TableHead></TableRow></TableHeader>
                <TableBody>
                  {report.vehicles.map((v) => (
                    <TableRow key={v.vehicle.id} className="cursor-pointer" title="Ver os abastecimentos deste veículo" onClick={() => setSearch(v.vehicle.plate)}>
                      <TableCell className="font-medium"><span className="plate">{vehicleLabel(v.vehicle)}</span>{v.vehicle.model ? <span className="block text-xs text-slate-500">{v.vehicle.model}</span> : null}</TableCell>
                      <TableCell className="text-right">{v.count}</TableCell>
                      <TableCell className="text-right">{num(v.liters)}</TableCell>
                      <TableCell className="text-right">{money(v.totalCost)}</TableCell>
                      <TableCell className="text-right font-semibold">{v.kmPerLiter != null ? `${num(v.kmPerLiter)} km/l` : <span className="font-normal text-slate-400">precisa de 2 tanques cheios</span>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">Abastecimentos{!loading && <span className="ml-1.5 font-normal text-slate-400 tabular-nums">{records.length}</span>}</h2>
            <ClearFilters active={!!search || onlyCheck} onClear={() => { setSearch(''); setOnlyCheck(false); }} />
          </div>
          {loading ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">Carregando…</p>
          ) : !records.length ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">{search || onlyCheck ? 'Nenhum abastecimento com esse filtro.' : <>Nenhum abastecimento no período. Os motoristas registram pelo aplicativo, em <strong>Abastecer</strong>.</>}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead><TableHead>Veículo</TableHead><TableHead>Motorista</TableHead><TableHead className="text-right">Km</TableHead>
                    <TableHead className="text-right">Litros</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Km/l</TableHead><TableHead>Cupom</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.map((r) => (
                    <TableRow key={r.id} className={ROW_EDGE[needsCheck(r) ? 'warn' : 'none']}>
                      <TableCell className="whitespace-nowrap">{format(new Date(r.filledAt), 'dd/MM HH:mm')}</TableCell>
                      <TableCell className="plate whitespace-nowrap">{vehicleLabel(r.vehicle)}</TableCell>
                      <TableCell>{r.driver.name}{r.station ? <span className="block text-xs text-slate-500">{r.station}</span> : null}</TableCell>
                      <TableCell className="text-right">{r.odometerKm.toLocaleString('pt-BR')}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{num(r.liters)}{r.fuelType ? <span className="block text-xs text-slate-500">{FUEL_LABEL[r.fuelType] ?? r.fuelType}{r.fullTank ? '' : ' · parcial'}</span> : !r.fullTank ? <span className="block text-xs text-slate-500">parcial</span> : null}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{money(r.totalCost)}{r.pricePerLiter != null ? (
                        needsCheck(r)
                          ? <span className="block text-xs font-semibold text-amber-700" title="Preço por litro fora do normal: confira o valor e os litros">{money(r.pricePerLiter)}/l · confira</span>
                          : <span className="block text-xs text-slate-500">{money(r.pricePerLiter)}/l</span>
                      ) : null}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{r.kmPerLiter != null ? <>{num(r.kmPerLiter)}<span className="block text-xs text-slate-500">{r.kmDriven?.toLocaleString('pt-BR')} km</span></> : '—'}</TableCell>
                      <TableCell>{r.photoUrl ? <a href={r.photoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-700 underline"><Camera className="h-4 w-4" aria-hidden="true" />Ver</a> : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
