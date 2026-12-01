'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BarChart3, Columns3, Layers, Repeat, Route as RouteIcon, Truck } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { dayBr } from '@/lib/electromechanical';
import { km } from '@/lib/routes-front';
import { Card, CardContent } from '@/components/ui/card';

export interface KmSummary {
  totals: { km: number; trips: number; vehicles: number; legs: number; openLegs: number };
  byDay: { day: string; km: number }[];
  byFront: { id: string | null; name: string; contract: string | null; km: number; trips: number; vehicles: { id: string; plate: string; prefix: string | null; km: number; trips: number }[] }[];
  byVehicle: { id: string; plate: string; prefix: string | null; km: number; trips: number; fronts: string[] }[];
}

const PERIODS = [
  { key: '7d', label: '7 dias' },
  { key: '30d', label: '30 dias' },
  { key: '90d', label: '90 dias' },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];
type ViewKey = 'charts' | 'board';

/** Dia da semana curto ("seg") de um AAAA-MM-DD, sem passar pelo fuso. */
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');

/**
 * Km rodados no painel inicial, para o gestor acompanhar a operação: gráfico por dia, km por frente de trabalho,
 * ranking de vans e um quadro (estilo kanban) com as vans usadas em cada frente. Os números vêm somados da API.
 */
export function KmDashboard() {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [view, setView] = useState<ViewKey>('charts');
  const [data, setData] = useState<KmSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [hover, setHover] = useState<number | null>(null);

  // O estado só muda quando a resposta chega.
  const load = useCallback(
    () =>
      api
        .get<KmSummary>('/routes/summary', { params: { period } })
        .then((res) => {
          setData(res.data);
          setError('');
        })
        .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar o km rodado.')))
        .finally(() => setLoading(false)),
    [period],
  );
  useEffect(() => { void load(); }, [load]);

  function changePeriod(next: PeriodKey) {
    setLoading(true);
    setHover(null);
    setPeriod(next);
  }

  const days = data?.byDay ?? [];
  const maxDay = Math.max(1, ...days.map((d) => d.km));
  const activeDays = days.filter((d) => d.km > 0).length;
  const average = activeDays ? Math.round((data?.totals.km ?? 0) / activeDays) : 0;
  const maxFront = Math.max(1, ...(data?.byFront ?? []).map((f) => f.km));
  const maxVehicle = Math.max(1, ...(data?.byVehicle ?? []).map((v) => v.km));
  const shown = hover != null ? days[hover] : null;
  const empty = !loading && !error && (data?.totals.legs ?? 0) === 0;

  return (
    <Card className="mt-6 shadow-sm">
      <CardContent className="p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><RouteIcon className="h-5 w-5 text-emerald-700" aria-hidden="true" />Km rodados</h2>
            <p className="text-sm text-slate-500">Registrados pelos motoristas no aplicativo, por dia, frente de trabalho e van.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Visão do km" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {([['charts', 'Gráficos', BarChart3], ['board', 'Quadro', Columns3]] as const).map(([key, label, Icon]) => (
                <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${view === key ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Período" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {PERIODS.map((p) => (
                <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => changePeriod(p.key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${period === p.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <p>{error}</p>
            <button type="button" className="shrink-0 font-medium underline" onClick={() => { setLoading(true); void load(); }}>Tentar de novo</button>
          </div>
        )}

        {loading && !data && <div className="mt-4 h-56 animate-pulse rounded-xl bg-slate-100" aria-label="Carregando km rodados" />}

        {empty && (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-8 text-center">
            <p className="font-medium text-slate-800">Nenhum km registrado neste período</p>
            <p className="mt-1 text-sm text-slate-500">Os km aparecem quando os motoristas registram a saída e a chegada no aplicativo.</p>
          </div>
        )}

        {data && !empty && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: 'Km rodados', value: km(data.totals.km), hint: data.totals.openLegs ? `${data.totals.openLegs} em andamento` : 'destinos encerrados' },
                { label: 'Viagens', value: km(data.totals.trips), hint: 'ida e volta' },
                { label: 'Vans usadas', value: km(data.totals.vehicles), hint: 'com rota no período' },
                { label: 'Média por dia', value: `${km(average)} km`, hint: `${activeDays} ${activeDays === 1 ? 'dia' : 'dias'} com rota` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                  <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{stat.value}</p>
                  <p className="text-xs text-slate-500">{stat.hint}</p>
                </div>
              ))}
            </div>

            {view === 'charts' ? (
              <div className="mt-5 grid gap-6 lg:grid-cols-5">
                <section className="lg:col-span-3" aria-label="Km por dia">
                  <div className="mb-2 flex min-h-[1.25rem] items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-800">Km por dia</h3>
                    <p className="text-xs tabular-nums text-slate-600" aria-live="polite">
                      {shown ? <><strong className="text-slate-900">{km(shown.km)} km</strong> · {weekday(shown.day)}, {dayBr(shown.day)}</> : 'Passe o mouse (ou toque) numa barra'}
                    </p>
                  </div>
                  <div className="flex h-44 items-end gap-px rounded-lg border border-slate-100 bg-slate-50/50 p-2" onMouseLeave={() => setHover(null)}>
                    {days.map((d, index) => (
                      <button key={d.day} type="button" aria-label={`${dayBr(d.day)}: ${km(d.km)} km`}
                        onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} onClick={() => setHover(index)}
                        className="group flex h-full min-w-0 flex-1 items-end focus-visible:outline-none">
                        <span className={`block w-full rounded-t-sm transition-colors ${hover === index ? 'bg-emerald-800' : d.km > 0 ? 'bg-emerald-500 group-hover:bg-emerald-700' : 'bg-slate-200'}`}
                          style={{ height: `${d.km > 0 ? Math.max(4, (d.km / maxDay) * 100) : 2}%` }} />
                      </button>
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                    <span>{days[0] ? dayBr(days[0].day) : ''}</span>
                    <span>{days.length ? dayBr(days[days.length - 1].day) : ''}</span>
                  </div>
                </section>

                <section className="lg:col-span-2" aria-label="Km por frente de trabalho">
                  <h3 className="mb-2 text-sm font-semibold text-slate-800">Km por frente de trabalho</h3>
                  <ul className="space-y-2.5">
                    {data.byFront.filter((front) => front.km > 0).slice(0, 6).map((front) => (
                      <li key={front.id ?? 'sem'}>
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-slate-800">{front.name}</span>
                          <span className="shrink-0 tabular-nums text-slate-600">{km(front.km)} km</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(2, (front.km / maxFront) * 100)}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="lg:col-span-5" aria-label="Vans que mais rodaram">
                  <h3 className="mb-2 text-sm font-semibold text-slate-800">Vans que mais rodaram</h3>
                  <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
                    {data.byVehicle.slice(0, 8).map((vehicle) => (
                      <li key={vehicle.id}>
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 truncate font-medium text-slate-800"><Truck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />{vehicle.plate}{vehicle.prefix ? ` · ${vehicle.prefix}` : ''}</span>
                          <span className="shrink-0 tabular-nums text-slate-600">{km(vehicle.km)} km</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.max(2, (vehicle.km / maxVehicle) * 100)}%` }} /></div>
                        {vehicle.fronts.length > 1 && <p className="mt-0.5 text-[11px] text-slate-500">Rodou em {vehicle.fronts.join(' e ')}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            ) : (
              <div className="mt-5 flex gap-3 overflow-x-auto pb-2" aria-label="Quadro de frentes de trabalho">
                {data.byFront.map((front) => (
                  <section key={front.id ?? 'sem'} className="w-72 shrink-0 rounded-xl border border-slate-200 bg-slate-50/70">
                    <header className="border-b border-slate-200 p-3">
                      <h3 className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900"><Layers className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />{front.name}</h3>
                      <p className="mt-0.5 text-xs text-slate-500"><strong className="tabular-nums text-slate-800">{km(front.km)} km</strong> · {front.trips} {front.trips === 1 ? 'viagem' : 'viagens'} · {front.vehicles.length} {front.vehicles.length === 1 ? 'van' : 'vans'}</p>
                    </header>
                    <ul className="space-y-2 p-2.5">
                      {front.vehicles.map((vehicle) => {
                        const others = (data.byVehicle.find((v) => v.id === vehicle.id)?.fronts ?? []).filter((name) => name !== front.name);
                        return (
                          <li key={vehicle.id} className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900"><Truck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />{vehicle.plate}</span>
                              <span className="text-sm font-bold tabular-nums text-slate-900">{km(vehicle.km)} km</span>
                            </div>
                            <p className="text-xs text-slate-500">{vehicle.prefix ? `${vehicle.prefix} · ` : ''}{vehicle.trips} {vehicle.trips === 1 ? 'viagem' : 'viagens'}</p>
                            {others.length > 0 && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800"><Repeat className="h-3 w-3" aria-hidden="true" />Também em {others.join(', ')}</p>}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}

            <div className="mt-4 text-right">
              <Link href="/dashboard/routes" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:underline">
                Ver o relatório completo e baixar em PDF ou CSV<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
