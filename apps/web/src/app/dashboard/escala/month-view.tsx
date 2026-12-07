'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Printer, Scale, Search } from 'lucide-react';
import api from '@/lib/api';
import { matchesSearch } from '@/lib/search';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { IssueList, legalRiskOf, useLegalRisk, type LegalIssue, type LegalRule } from './legal';

interface Cell { vehicle: string | null; vehicleId: string | null; front: string | null; workFrontId: string | null; destination: string | null; notes: string | null; start: string | null; end: string | null; risk: string | null }
interface MonthData { month: string; days: string[]; rows: { driver: { id: string; name: string; matricula: string | null }; days: Record<string, Cell>; issues: LegalIssue[] }[]; rules: LegalRule[]; vehicles: Options['vehicles']; fronts: Options['fronts'] }
interface Options { vehicles: { id: string; label: string; unitId: string }[]; fronts: { id: string; name: string; unitId: string }[] }

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
};
const monthTitle = (month: string) => {
  const text = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Escala do mês: grade de motoristas por dia (o veículo de cada dia) e, por motorista, "Definir no mês" para aplicar
 * veículo, frente e destino aos dias da semana escolhidos. Clicar num dia abre a escala daquele dia.
 */
export function MonthView({ initialMonth, today }: { initialMonth: string; today: string }) {
  const [month, setMonth] = useState(initialMonth);
  const [data, setData] = useState<MonthData | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  // Um dia de um motorista, editado direto na grade.
  const [cellEdit, setCellEdit] = useState<{ driver: { id: string; name: string }; day: string; cell: Cell | null } | null>(null);
  const [openIssues, setOpenIssues] = useState<string | null>(null);
  const [showLaws, setShowLaws] = useState(false);
  const [laws, setLaws] = useState<{ rules: LegalRule[]; notes: { title: string; text: string }[] } | null>(null);
  const toggleLaws = () => {
    if (!laws) api.get('/assignments/rules').then((res) => setLaws(res.data)).catch(() => notify('Não foi possível carregar as leis.'));
    setShowLaws((v) => !v);
  };

  const load = useCallback(() => {
    return api
      .get<MonthData>('/assignments/month', { params: { month } })
      .then((res) => {
        setData(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a escala do mês.')));
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => matchesSearch(search, r.driver.name, r.driver.matricula)), [data, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <p className="w-44 text-center text-sm font-semibold text-slate-800">{monthTitle(month)}</p>
          <Button variant="outline" size="icon" aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <p className="text-xs text-slate-500">Clique em qualquer dia para definir o turno, o veículo e o destino, ou deixar de folga.</p>
        <Button variant="outline" size="sm" onClick={() => window.open(`/imprimir/escala?month=${month}`, '_blank')}>
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />Imprimir
        </Button>
        <div className="relative sm:ml-auto sm:w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
          <Input className="pl-8" placeholder="Motorista ou matrícula" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <Card>
        <CardContent className="p-0">
          {!data ? (
            <p className="p-6 text-sm text-slate-500">Carregando…</p>
          ) : !rows.length ? (
            <p className="p-6 text-sm text-slate-500">Nenhum motorista encontrado.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="sticky left-0 z-10 min-w-[190px] bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600">Motorista</th>
                    {data.days.map((day) => {
                      const wd = weekday(day);
                      return (
                        <th key={day} className={`min-w-[44px] px-1 py-2 text-center font-medium ${day === today ? 'text-emerald-700' : wd === 0 ? 'text-rose-500' : 'text-slate-500'}`}>
                          <span className="block text-[10px] uppercase">{WEEKDAYS[wd]}</span>
                          <span className="block text-sm">{day.slice(8)}</span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.driver.id} className="border-t">
                      <td className="sticky left-0 z-10 bg-white px-3 py-2">
                        <p className="truncate font-medium text-slate-900">{row.driver.name}</p>
                        <button type="button" className="mt-0.5 inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline" onClick={() => setEditing(row.driver)}>
                          <CalendarRange className="h-3 w-3" aria-hidden="true" />Definir no mês
                        </button>
                        {row.issues.length > 0 && (() => {
                          const errors = row.issues.filter((i) => i.severity === 'ERRO').length;
                          const alerts = row.issues.length - errors;
                          return (
                            <button type="button" onClick={() => setOpenIssues(openIssues === row.driver.id ? null : row.driver.id)} className={`mt-1 block rounded-full px-2 py-0.5 text-[10px] font-semibold ${errors ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>
                              {errors ? `${errors} fora da lei` : ''}{errors && alerts ? ' · ' : ''}{alerts ? `${alerts} atenção` : ''}
                            </button>
                          );
                        })()}
                      </td>
                      {data.days.map((day) => {
                        const cell = row.days[day];
                        const title = cell ? [cell.start && cell.end ? `${cell.start}–${cell.end}` : null, cell.vehicle, cell.front, cell.destination, cell.risk ? `Fora da lei (${cell.risk})` : null].filter(Boolean).join(' · ') : 'Folga';
                        return (
                          <td key={day} className="px-0.5 py-1 text-center">
                            <button
                              type="button"
                              title={`${day.slice(8)}/${day.slice(5, 7)}: ${title}`}
                              onClick={() => setCellEdit({ driver: row.driver, day, cell: cell ?? null })}
                              className={`h-10 w-full rounded-md px-0.5 text-[10px] font-semibold leading-tight ${cell ? (cell.risk ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-300 hover:bg-rose-100' : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100') : 'text-slate-300 hover:bg-slate-100'}`}
                            >
                              {cell ? (
                                <>
                                  {cell.start && cell.end && <span className="block font-normal tabular-nums">{cell.start.slice(0, 2)}–{cell.end.slice(0, 2)}</span>}
                                  <span className="block truncate">{cell.vehicle ?? (cell.destination ? '✓' : '•')}</span>
                                </>
                              ) : 'F'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {openIssues && data && (() => {
        const row = data.rows.find((r) => r.driver.id === openIssues);
        return row ? (
          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-sm font-semibold text-slate-900">Conferência legal: {row.driver.name} em {monthTitle(month).toLowerCase()}</p>
              <IssueList issues={row.issues} rules={data.rules} />
            </CardContent>
          </Card>
        ) : null;
      })()}

      <Card>
        <CardContent className="p-0">
          <button type="button" onClick={toggleLaws} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-800">
            <Scale className="h-4 w-4 text-emerald-700" aria-hidden="true" />Leis que a escala segue
            <ChevronDown className={`ml-auto h-4 w-4 transition ${showLaws ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {showLaws && laws && (
            <div className="space-y-3 border-t px-4 py-3 text-sm">
              {laws.rules.filter((r) => r.code !== 'SEM_HORARIO').map((r) => (
                <div key={r.code}>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-slate-700">{r.rule}</p>
                  <p className="text-xs text-slate-500"><strong>Lei:</strong> {r.law}. <strong>Penalidades:</strong> {r.penalty}</p>
                </div>
              ))}
              {laws.notes.map((n) => (
                <div key={n.title}>
                  <p className="font-semibold text-slate-900">{n.title}</p>
                  <p className="text-slate-700">{n.text}</p>
                </div>
              ))}
              <p className="text-xs text-slate-500">Resumo informativo da legislação vigente (EC 141/2026, CLT com a Lei 13.103/2015 e a ADI 5322, Lei 605/1949 e Código de Trânsito). Confirme com o jurídico e com o acordo coletivo da categoria.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {editing && data && (
        <BulkDialog driver={editing} month={month} days={data.days} options={data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
      )}
      {cellEdit && data && (
        <DayDialog edit={cellEdit} options={data} onClose={() => setCellEdit(null)} onSaved={() => { setCellEdit(null); void load(); }} />
      )}
    </div>
  );
}

const dayTitle = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Um dia de um motorista, editado direto na grade: turno, veículo, frente, destino e observação, ou folga. A
 * conferência legal vale aqui também (fora da lei só grava com o risco assumido).
 */
function DayDialog({ edit, options, onClose, onSaved }: { edit: { driver: { id: string; name: string }; day: string; cell: Cell | null }; options: Options; onClose: () => void; onSaved: () => void }) {
  const c = edit.cell;
  const [start, setStart] = useState(c?.start ?? '07:00');
  const [end, setEnd] = useState(c?.end ?? '16:00');
  const [vehicleId, setVehicleId] = useState(c?.vehicleId ?? '');
  const [workFrontId, setWorkFrontId] = useState(c?.workFrontId ?? '');
  const [destinationName, setDestinationName] = useState(c?.destination ?? '');
  const [notes, setNotes] = useState(c?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);

  async function put(body: Record<string, unknown>, okText: string) {
    setSaving(true);
    setError('');
    try {
      try {
        await api.put('/assignments', body);
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, edit.driver.name);
        if (!note) return;
        await api.put('/assignments', { ...body, acceptRisk: true, riskNote: note });
      }
      notify(okText, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a escala do dia.'));
    } finally {
      setSaving(false);
    }
  }

  const save = () => put(
    { day: edit.day, driverId: edit.driver.id, shiftStart: start || null, shiftEnd: end || null, vehicleId: vehicleId || null, workFrontId: workFrontId || null, destinationName: destinationName.trim() || null, notes: notes.trim() || null },
    'Dia salvo na escala.',
  );
  // Folga: sem nada no dia (a API apaga a escala do dia).
  const dayOff = () => put({ day: edit.day, driverId: edit.driver.id }, 'Dia marcado como folga.');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{edit.driver.name}</DialogTitle>
          <DialogDescription>{dayTitle(edit.day)}{c ? '' : ' · hoje está de folga'}</DialogDescription>
        </DialogHeader>
        {c?.risk && <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">Gravado fora da lei com risco assumido — {c.risk}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="day-start" className="text-xs">Início do turno</Label>
            <Input id="day-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="day-end" className="text-xs">Fim do turno</Label>
            <Input id="day-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="day-vehicle" className="text-xs">Veículo</Label>
            <select id="day-vehicle" className={selectClass} value={vehicleId} onChange={(e) => {
              const next = options.vehicles.find((v) => v.id === e.target.value);
              const keep = !next || options.fronts.find((f) => f.id === workFrontId)?.unitId === next.unitId;
              setVehicleId(e.target.value);
              if (!keep) setWorkFrontId('');
            }}>
              <option value="">Sem veículo</option>
              {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="day-front" className="text-xs">Frente de trabalho</Label>
            <select id="day-front" className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)} disabled={!fronts.length}>
              <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
              {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="day-destination" className="text-xs">Destino</Label>
            <Input id="day-destination" maxLength={120} value={destinationName} onChange={(e) => setDestinationName(e.target.value)} placeholder="Ex.: Obra Norte" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="day-notes" className="text-xs">Observação</Label>
            <Input id="day-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Aparece no app" />
          </div>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-slate-700" disabled={saving || !c} onClick={dayOff}>Deixar de folga</Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar o dia'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

/** Definir no mês: veículo, frente, destino e observação nos dias da semana escolhidos, num intervalo do mês. */
function BulkDialog({ driver, month, days, options, onClose, onSaved }: { driver: { id: string; name: string }; month: string; days: string[]; options: Options; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState(days[0] ?? `${month}-01`);
  const [to, setTo] = useState(days[days.length - 1] ?? `${month}-28`);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [vehicleId, setVehicleId] = useState('');
  const [workFrontId, setWorkFrontId] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [notes, setNotes] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const legal = useLegalRisk();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);

  async function submit(clear: boolean) {
    setSaving(true);
    setError('');
    const body = {
      driverId: driver.id,
      from,
      to,
      weekdays,
      ...(clear
        ? { clear: true }
        : { shiftStart: start || null, shiftEnd: end || null, vehicleId: vehicleId || null, workFrontId: workFrontId || null, destinationName: destinationName.trim() || null, notes: notes.trim() || null, overwrite }),
    };
    try {
      let res;
      try {
        res = await api.post<{ saved: number; kept: number; removed: number }>('/assignments/bulk', body);
      } catch (err) {
        // Fora da lei: mostra os riscos e só grava se o usuário assumir, com justificativa.
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, driver.name);
        if (!note) return;
        res = await api.post<{ saved: number; kept: number; removed: number }>('/assignments/bulk', { ...body, acceptRisk: true, riskNote: note });
      }
      const r = res.data;
      notify(
        clear
          ? `${r.removed} ${r.removed === 1 ? 'dia apagado' : 'dias apagados'} da escala de ${driver.name}.`
          : `${r.saved} ${r.saved === 1 ? 'dia escalado' : 'dias escalados'} para ${driver.name}${r.kept ? ` (${r.kept} já tinham escala e foram mantidos)` : ''}.`,
        'success',
      );
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a escala.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Escala de {driver.name} no mês</DialogTitle>
          <DialogDescription>Aplica a mesma escala aos dias da semana escolhidos. Depois, ajuste os dias diferentes (folgas, trocas) clicando no dia.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-from" className="text-xs">De</Label>
            <Input id="bulk-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-to" className="text-xs">Até</Label>
            <Input id="bulk-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-700">Dias da semana</p>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((label, wd) => {
              const on = weekdays.includes(wd);
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setWeekdays((all) => (on ? all.filter((d) => d !== wd) : [...all, wd].sort()))}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-start" className="text-xs">Início do turno</Label>
            <Input id="bulk-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-end" className="text-xs">Fim do turno</Label>
            <Input id="bulk-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">O sistema confere a jornada, o descanso entre jornadas (11 h), as folgas (2 por semana a partir de 16/12/2026) e as horas da semana antes de gravar.</p>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-vehicle" className="text-xs">Veículo</Label>
            <select id="bulk-vehicle" className={selectClass} value={vehicleId} onChange={(e) => { setVehicleId(e.target.value); setWorkFrontId(''); }}>
              <option value="">Sem veículo</option>
              {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-front" className="text-xs">Frente de trabalho</Label>
            <select id="bulk-front" className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)} disabled={!fronts.length}>
              <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
              {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-destination" className="text-xs">Destino</Label>
            <Input id="bulk-destination" maxLength={120} value={destinationName} onChange={(e) => setDestinationName(e.target.value)} placeholder="Ex.: Obra Norte" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-notes" className="text-xs">Observação</Label>
            <Input id="bulk-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Aparece no app" />
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          <span>Substituir os dias que já têm escala <span className="block text-xs text-slate-500">Desmarcado: só preenche os dias vazios e mantém os ajustes já feitos.</span></span>
        </label>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-rose-700 hover:bg-rose-50 hover:text-rose-800" disabled={saving || !weekdays.length} onClick={() => submit(true)}>
            Apagar a escala desses dias
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="button" disabled={saving || !weekdays.length} onClick={() => submit(false)}>{saving ? 'Salvando…' : 'Aplicar'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}
