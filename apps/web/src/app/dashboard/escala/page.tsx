'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Save, Search, Truck } from 'lucide-react';
import api from '@/lib/api';
import { localIsoToday } from '@/lib/electromechanical';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import { confirmAction, notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MonthView } from './month-view';
import { legalRiskOf, useLegalRisk } from './legal';

interface AssignmentRow {
  driver: { id: string; name: string; matricula: string | null };
  assignment: { id: string; vehicleId: string | null; workFrontId: string | null; destinationName: string | null; notes: string | null; updatedByName: string | null; shiftStart: string | null; shiftEnd: string | null; riskNote: string | null; riskAcceptedBy: string | null } | null;
  realization: { state: 'NAO_SAIU' | 'SAIU' | 'OUTRO_VEICULO'; startedAt: string | null; vehicleId: string | null };
}
interface DayView {
  day: string;
  today: string;
  vehicles: { id: string; label: string; unitId: string }[];
  fronts: { id: string; name: string; unitId: string }[];
  rows: AssignmentRow[];
}
interface Draft { start: string; end: string; vehicleId: string; workFrontId: string; destinationName: string; notes: string }

const EMPTY: Draft = { start: '', end: '', vehicleId: '', workFrontId: '', destinationName: '', notes: '' };
const draftOf = (row: AssignmentRow): Draft => ({
  start: row.assignment?.shiftStart ?? '',
  end: row.assignment?.shiftEnd ?? '',
  vehicleId: row.assignment?.vehicleId ?? '',
  workFrontId: row.assignment?.workFrontId ?? '',
  destinationName: row.assignment?.destinationName ?? '',
  notes: row.assignment?.notes ?? '',
});
const same = (a: Draft, b: Draft) => a.start === b.start && a.end === b.end && a.vehicleId === b.vehicleId && a.workFrontId === b.workFrontId && a.destinationName.trim() === b.destinationName.trim() && a.notes.trim() === b.notes.trim();
const shiftDay = (day: string, delta: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};
const dayTitle = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/** Escala do dia: veículo, frente de trabalho e destino previstos de cada motorista; o app já preenche a rota. */
export default function AssignmentsPage() {
  const [day, setDay] = useState(() => localIsoToday());
  const [tab, setTab] = useState<'day' | 'month'>('day');
  const [view, setView] = useState<DayView | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(() => {
    return api
      .get<DayView>('/assignments', { params: { day } })
      .then((res) => {
        setView(res.data);
        setDrafts(Object.fromEntries(res.data.rows.map((row) => [row.driver.id, draftOf(row)])));
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a escala.')))
      .finally(() => setLoading(false));
  }, [day]);

  useEffect(() => { void load(); }, [load]);

  const changed = useMemo(() => (view?.rows ?? []).filter((row) => !same(drafts[row.driver.id] ?? EMPTY, draftOf(row))), [view, drafts]);
  const rows = useMemo(() => (view?.rows ?? []).filter((row) => matchesSearch(search, row.driver.name, row.driver.matricula)), [view, search]);
  const counts = useMemo(() => {
    const all = view?.rows ?? [];
    const scheduled = all.filter((r) => r.assignment);
    return {
      scheduled: scheduled.length,
      left: scheduled.filter((r) => r.realization.state === 'SAIU').length,
      other: scheduled.filter((r) => r.realization.state === 'OUTRO_VEICULO').length,
      notYet: scheduled.filter((r) => r.realization.state === 'NAO_SAIU').length,
    };
  }, [view]);
  const isPastOrToday = !!view && view.day <= view.today;

  function update(driverId: string, patch: Partial<Draft>) {
    setDrafts((all) => ({ ...all, [driverId]: { ...(all[driverId] ?? EMPTY), ...patch } }));
  }

  async function goTo(next: string) {
    if (next === day) return;
    if (changed.length && !(await confirmAction({ title: 'Descartar alterações?', message: `Há ${changed.length} ${changed.length === 1 ? 'motorista alterado' : 'motoristas alterados'} sem salvar.`, confirmLabel: 'Descartar' }))) return;
    setLoading(true);
    setDay(next);
  }

  const legal = useLegalRisk();

  async function saveAll() {
    setSaving(true);
    let failed = 0;
    for (const row of changed) {
      const d = drafts[row.driver.id] ?? EMPTY;
      const body = {
        day,
        driverId: row.driver.id,
        shiftStart: d.start || null,
        shiftEnd: d.end || null,
        vehicleId: d.vehicleId || null,
        workFrontId: d.workFrontId || null,
        destinationName: d.destinationName.trim() || null,
        notes: d.notes.trim() || null,
      };
      try {
        await api.put('/assignments', body);
      } catch (err) {
        // Fora da lei: mostra os riscos e só grava se o usuário assumir, com justificativa.
        const risk = legalRiskOf(err);
        const note = risk ? await legal.ask(risk, row.driver.name) : null;
        if (risk && !note) {
          failed++;
          continue;
        }
        try {
          if (note) await api.put('/assignments', { ...body, acceptRisk: true, riskNote: note });
          else throw err;
        } catch (again) {
          failed++;
          notify(`${row.driver.name}: ${apiErrorMessage(again, 'não foi possível salvar.')}`);
        }
      }
    }
    setSaving(false);
    if (!failed) notify('Escala salva. Os motoristas veem no app ao atualizar os dados.', 'success');
    void load();
  }

  async function copyPrevious() {
    try {
      const res = await api.post<{ copied: number; kept: number }>('/assignments/copy', { from: shiftDay(day, -1), to: day });
      notify(res.data.copied ? `${res.data.copied} ${res.data.copied === 1 ? 'escala copiada' : 'escalas copiadas'} do dia anterior.` : 'Nada para copiar: o dia anterior não tem escala nova para este dia.', res.data.copied ? 'success' : 'info');
      void load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível copiar a escala.'));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><CalendarDays className="h-6 w-6 text-emerald-700" aria-hidden="true" />Escala</h1>
          <p className="text-sm text-slate-600">Veículo, frente de trabalho e destino previstos de cada motorista. O app mostra a escala e já preenche a rota (o motorista pode mudar).</p>
        </div>
        {tab === 'day' && <div className="flex gap-2">
          <Button variant="outline" onClick={copyPrevious} disabled={loading || saving}>
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copiar do dia anterior
          </Button>
          <Button onClick={saveAll} disabled={!changed.length || saving}>
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />{saving ? 'Salvando…' : changed.length ? `Salvar (${changed.length})` : 'Salvar'}
          </Button>
        </div>}
      </div>

      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm" role="tablist">
        {(['day', 'month'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={async () => {
              if (t === 'month' && changed.length && !(await confirmAction({ title: 'Descartar alterações?', message: `Há ${changed.length} ${changed.length === 1 ? 'motorista alterado' : 'motoristas alterados'} sem salvar neste dia.`, confirmLabel: 'Descartar' }))) return;
              if (t === 'day' && tab === 'month') void load();
              setTab(t);
            }}
            className={`rounded-md px-4 py-1.5 font-medium ${tab === t ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            {t === 'day' ? 'Dia' : 'Mês'}
          </button>
        ))}
      </div>

      {tab === 'month' ? (
        <MonthView
          initialMonth={day.slice(0, 7)}
          today={view?.today ?? localIsoToday()}
          options={view ? { vehicles: view.vehicles, fronts: view.fronts } : null}
          onOpenDay={(next) => {
            setTab('day');
            if (next !== day) {
              setLoading(true);
              setDay(next);
            } else void load();
          }}
        />
      ) : (
        <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Dia anterior" onClick={() => goTo(shiftDay(day, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <Input type="date" value={day} onChange={(e) => e.target.value && goTo(e.target.value)} className="w-40" aria-label="Dia da escala" />
          <Button variant="outline" size="icon" aria-label="Próximo dia" onClick={() => goTo(shiftDay(day, 1))}><ChevronRight className="h-4 w-4" /></Button>
          <Button variant="ghost" onClick={() => goTo(localIsoToday())}>Hoje</Button>
        </div>
        <p className="text-sm font-medium text-slate-700">{dayTitle(day)}</p>
        <div className="relative sm:ml-auto sm:w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
          <Input className="pl-8" placeholder="Motorista ou matrícula" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isPastOrToday && counts.scheduled > 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-slate-700">{plural(counts.scheduled, 'escalado', 'escalados')}</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800">{plural(counts.left, 'saiu', 'saíram')} com o veículo escalado</span>
          {counts.other > 0 && <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">{counts.other} com outro veículo</span>}
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-slate-600">{counts.notYet} ainda não {counts.notYet === 1 ? 'saiu' : 'saíram'}</span>
        </div>
      )}

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <Card>
        <CardContent className="p-0">
          {loading && !view ? (
            <p className="p-6 text-sm text-slate-500">Carregando…</p>
          ) : !rows.length ? (
            <p className="p-6 text-sm text-slate-500">Nenhum motorista encontrado. A escala lista os colaboradores ativos com a função Motorista ou com acesso de motorista ao app.</p>
          ) : (
            <ul className="divide-y">
              {rows.map((row) => {
                const d = drafts[row.driver.id] ?? EMPTY;
                const vehicle = view?.vehicles.find((v) => v.id === d.vehicleId);
                const fronts = (view?.fronts ?? []).filter((f) => !vehicle || f.unitId === vehicle.unitId);
                const dirty = !same(d, draftOf(row));
                const r = row.realization;
                const usedLabel = r.vehicleId ? view?.vehicles.find((v) => v.id === r.vehicleId)?.label : null;
                return (
                  <li key={row.driver.id} className={`grid gap-3 px-4 py-3 lg:grid-cols-[minmax(150px,1fr)_auto_1fr_1fr_1fr_1fr] lg:items-center ${dirty ? 'bg-amber-50/60' : ''}`}>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{row.driver.name}</p>
                      <p className="text-xs text-slate-500">
                        {row.driver.matricula ?? 'Sem matrícula'}
                        {isPastOrToday && row.assignment && (
                          r.state === 'NAO_SAIU' ? ' · ainda não saiu'
                            : r.state === 'SAIU' ? ` · saiu às ${hhmm(r.startedAt!)}`
                            : ` · saiu às ${hhmm(r.startedAt!)} com ${usedLabel ?? 'outro veículo'}`
                        )}
                      </p>
                      {row.assignment?.riskNote && (
                        <p className="mt-0.5 text-[11px] font-medium text-rose-700" title={`Risco assumido por ${row.assignment.riskAcceptedBy ?? '—'}: ${row.assignment.riskNote}`}>
                          Fora da lei · risco assumido por {row.assignment.riskAcceptedBy ?? '—'}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1" title="Turno previsto (fim antes do início = termina no dia seguinte)">
                      <Input type="time" aria-label={`Início do turno de ${row.driver.name}`} value={d.start} onChange={(e) => update(row.driver.id, { start: e.target.value })} className="w-[6.5rem]" />
                      <span className="text-slate-400">–</span>
                      <Input type="time" aria-label={`Fim do turno de ${row.driver.name}`} value={d.end} onChange={(e) => update(row.driver.id, { end: e.target.value })} className="w-[6.5rem]" />
                    </div>
                    <label className="flex items-center gap-2">
                      <Truck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <select aria-label={`Veículo de ${row.driver.name}`} className={selectClass} value={d.vehicleId} onChange={(e) => {
                        const next = view?.vehicles.find((v) => v.id === e.target.value);
                        const keepFront = !next || (view?.fronts.find((f) => f.id === d.workFrontId)?.unitId === next.unitId);
                        update(row.driver.id, { vehicleId: e.target.value, ...(keepFront ? {} : { workFrontId: '' }) });
                      }}>
                        <option value="">Sem veículo</option>
                        {(view?.vehicles ?? []).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                      </select>
                    </label>
                    <select aria-label={`Frente de ${row.driver.name}`} className={selectClass} value={d.workFrontId} onChange={(e) => update(row.driver.id, { workFrontId: e.target.value })} disabled={!fronts.length}>
                      <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
                      {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                    <Input aria-label={`Destino de ${row.driver.name}`} placeholder="Destino" maxLength={120} value={d.destinationName} onChange={(e) => update(row.driver.id, { destinationName: e.target.value })} />
                    <Input aria-label={`Observação para ${row.driver.name}`} placeholder="Observação (aparece no app)" maxLength={300} value={d.notes} onChange={(e) => update(row.driver.id, { notes: e.target.value })} />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
        </>
      )}
      {legal.dialog}
    </div>
  );
}
