'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { ChevronDown, Layers, Repeat, Truck } from 'lucide-react';
import { dayBr } from '@/lib/electromechanical';
import { NO_FRONT, km, sharedVans, type FrontBlock } from '@/lib/routes-front';
import { formatKm } from '@/lib/utils';
import { Card } from '@/components/ui/card';

const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '—');

/**
 * Relatório de km por frente de trabalho: cada frente mostra as vans que rodaram nela e todos os registros
 * de km de cada uma. A van não é fixa de uma frente, então a mesma placa pode aparecer em várias.
 */
export function RoutesByFront({ blocks, loading }: { blocks: FrontBlock[]; loading: boolean }) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const shared = sharedVans(blocks);
  const max = Math.max(1, ...blocks.map((b) => b.km));

  if (loading && blocks.length === 0) {
    return <div className="space-y-3" aria-label="Carregando frentes">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-100" />)}</div>;
  }
  if (blocks.length === 0) {
    return (
      <Card className="shadow-sm">
        <p className="p-10 text-center text-sm text-slate-500">Nenhuma rota neste período.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {blocks.map((block) => {
        const open = opened[block.key] ?? blocks.length === 1;
        const panelId = `front-${block.key}`;
        const none = block.name === NO_FRONT;
        return (
          <Card key={block.key} className="overflow-hidden shadow-sm">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpened((o) => ({ ...o, [block.key]: !open }))}
              className="flex w-full items-center gap-4 p-4 text-left transition-colors hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 sm:p-5"
            >
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${none ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'}`}>
                <Layers className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-slate-900">{block.name}</span>
                <span className="block truncate text-xs text-slate-500">
                  {[block.contract && `Contrato ${block.contract}`, `${block.vehicles.length} ${block.vehicles.length === 1 ? 'veículo' : 'veículos'}`, `${block.drivers} ${block.drivers === 1 ? 'motorista' : 'motoristas'}`, `${block.trips} ${block.trips === 1 ? 'viagem' : 'viagens'}`].filter(Boolean).join(' · ')}
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <span className="block h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(2, (block.km / max) * 100)}%` }} />
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{formatKm(block.km)}</span>
                {block.openLegs > 0 && <span className="block text-xs text-amber-700">{block.openLegs} em andamento</span>}
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {open && (
              <div id={panelId} className="space-y-4 border-t border-slate-100 bg-slate-50/60 p-4 sm:p-5">
                {block.vehicles.map((vehicle) => {
                  const others = (shared.get(vehicle.plate) ?? []).filter((name) => name !== block.name);
                  return (
                    <section key={vehicle.vehicleId} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-3 py-2.5">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-900">
                          <Truck className="h-4 w-4 text-slate-500" aria-hidden="true" />
                          {vehicle.plate}{vehicle.prefix ? <span className="font-normal text-slate-500"> · {vehicle.prefix}</span> : null}
                        </span>
                        <span className="text-xs text-slate-600">
                          <strong className="tabular-nums text-slate-900">{formatKm(vehicle.km)}</strong> · {vehicle.trips} {vehicle.trips === 1 ? 'viagem' : 'viagens'} · {vehicle.days} {vehicle.days === 1 ? 'dia' : 'dias'}
                        </span>
                        {others.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800" title="A van não é fixa de uma frente">
                            <Repeat className="h-3 w-3" aria-hidden="true" />Também em {others.join(', ')}
                          </span>
                        )}
                      </header>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left text-xs text-slate-500">
                              <th className="px-3 py-2 font-medium">Data</th>
                              <th className="px-3 py-2 font-medium">Saída → chegada</th>
                              <th className="px-3 py-2 font-medium">Motorista</th>
                              <th className="hidden px-3 py-2 font-medium md:table-cell">Destino</th>
                              <th className="px-3 py-2 text-right font-medium">Km inicial → final</th>
                              <th className="px-3 py-2 text-right font-medium">Km rodado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {vehicle.legs.map((r) => (
                              <tr key={r.id}>
                                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{dayBr(r.day)}</td>
                                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{hhmm(r.startedAt)} → {hhmm(r.endedAt)}</td>
                                <td className="px-3 py-2 text-slate-900">{r.driver.name}</td>
                                <td className="hidden px-3 py-2 text-slate-600 md:table-cell">{r.kind === 'IDA' ? 'Ida' : 'Volta'}: {r.routeLabel}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{km(r.startKm)} → {r.endKm == null ? <span className="text-amber-700">em andamento</span> : km(r.endKm)}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{r.kmDriven == null ? '—' : formatKm(r.kmDriven)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
