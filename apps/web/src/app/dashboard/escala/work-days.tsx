'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, Eraser, Repeat, UserMinus } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { confirmAction, notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { localIsoToday } from '@/lib/electromechanical';
import { shownCode, type DayMark, type LegendItem } from '@/lib/schedule-legend';
import { legalRiskOf, useLegalRisk } from './legal';
import type { WorkScale } from './sheet';

interface DayCell { code?: string | null; start: string | null; end: string | null; breakStart?: string | null; breakEnd?: string | null; vehicleId: string | null; workFrontId: string | null }
interface Row { driver: { id: string; name: string; workScale?: string | null }; days: Record<string, DayCell>; marks?: Record<string, DayMark> }
interface Options { vehicles: { id: string; label: string; unitId: string }[]; fronts: { id: string; name: string; unitId: string }[]; legend?: LegendItem[] }
interface Result { created: number; updated: number; removed: number }

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/**
 * Ciclo da escala em dias: "5X2" = 5 de trabalho e 2 de folga; "12X36" (horas) = 1 dia de trabalho e 1 de folga;
 * "24X48" = 1 e 2. Sem ciclo reconhecível: null.
 */
export function scaleCycle(code: string | null | undefined): { on: number; off: number } | null {
  const m = /^(\d+)X(\d+)$/i.exec(code ?? '');
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a >= 12) {
    const total = Math.round((a + b) / 24);
    return total >= 2 ? { on: 1, off: total - 1 } : null;
  }
  return a > 0 && b > 0 ? { on: a, off: b } : null;
}

/** Dias de trabalho seguindo o ciclo, a partir do primeiro dia de trabalho (o ciclo vale também para trás). */
export function cycleDays(days: string[], cycle: { on: number; off: number }, firstWork: string): string[] {
  const size = cycle.on + cycle.off;
  return days.filter((d) => ((dayDiff(d, firstWork) % size) + size) % size < cycle.on);
}

/** Jornada mais usada pela pessoa no mês (os dias novos começam com ela). */
function usual(cells: DayCell[]) {
  const count = new Map<string, number>();
  for (const c of cells) if (c.start && c.end) {
    const key = [c.start, c.end, c.breakStart ?? '', c.breakEnd ?? ''].join('|');
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const [start = '07:00', end = '16:00', breakStart = '', breakEnd = ''] = best?.split('|') ?? [];
  return { start, end, breakStart, breakEnd };
}

/**
 * Dias de trabalho do colaborador no mês, marcados um a um no calendário: cada dia é trabalho ou folga. Dá para
 * preencher pelo ciclo da escala (5x2, 4x2, 12x36...) a partir do primeiro dia de trabalho e depois acertar dia a dia.
 * Ao gravar, os dias novos ganham o horário escolhido e os dias desmarcados saem da escala (folga). Dias com ausência
 * (férias, atestado...) e os que já passaram não mudam.
 */
export function WorkDaysDialog({ row, month, monthLabel, days, scales, options, onClose, onSaved, onRemoved, onWeekdays }: {
  row: Row; month: string; monthLabel: string; days: string[]; scales: WorkScale[]; options: Options;
  onClose: () => void; onSaved: () => void; onRemoved?: () => void; onWeekdays?: () => void;
}) {
  const today = localIsoToday();
  const initial = useMemo(() => new Set(Object.keys(row.days).filter((d) => days.includes(d))), [row.days, days]);
  const [work, setWork] = useState<Set<string>>(initial);
  const [includePast, setIncludePast] = useState(false);
  const shift = useMemo(() => usual(Object.values(row.days)), [row.days]);
  const [start, setStart] = useState(shift.start);
  const [end, setEnd] = useState(shift.end);
  const [breakStart, setBreakStart] = useState(shift.breakStart);
  const [breakEnd, setBreakEnd] = useState(shift.breakEnd);
  const [applyToKept, setApplyToKept] = useState(false);
  const [vehicleId, setVehicleId] = useState('');
  const [workFrontId, setWorkFrontId] = useState('');
  const [scale, setScale] = useState(row.driver.workScale && scaleCycle(row.driver.workScale) ? row.driver.workScale : '5X2');
  const [firstWork, setFirstWork] = useState(() => days.find((d) => initial.has(d)) ?? days.find((d) => weekday(d) === 1) ?? days[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();

  const from = !includePast && today > days[0] && today <= days[days.length - 1] ? today : null;
  const locked = (d: string) => !!row.marks?.[d] || (!!from && d < from);
  const editable = days.filter((d) => !locked(d));
  const added = editable.filter((d) => work.has(d) && !initial.has(d));
  const removed = editable.filter((d) => !work.has(d) && initial.has(d));
  const workCount = days.filter((d) => work.has(d) && !row.marks?.[d]).length;
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);
  const cycle = scaleCycle(scale);
  const cycleScales = scales.filter((s) => scaleCycle(s.code));
  const lead = weekday(days[0]);

  function toggle(d: string) {
    if (locked(d)) return;
    setWork((all) => {
      const next = new Set(all);
      if (next.has(d)) next.delete(d); else next.add(d);
      return next;
    });
    setError('');
  }

  // Preenche os dias editáveis (os travados ficam como estão).
  function fill(pick: (d: string) => boolean) {
    setWork((all) => new Set([...[...all].filter((d) => locked(d)), ...editable.filter(pick)]));
    setError('');
  }

  async function save() {
    if (added.length && (!start || !end)) return setError('Informe o horário do turno para os dias novos.');
    if (!!breakStart !== !!breakEnd) return setError('Informe o início e o fim do almoço (ou deixe os dois vazios).');
    setSaving(true);
    setError('');
    const body = {
      driverId: row.driver.id,
      month,
      from,
      workDays: editable.filter((d) => work.has(d)),
      shiftStart: start || null,
      shiftEnd: end || null,
      breakStart: breakStart || null,
      breakEnd: breakEnd || null,
      vehicleId: vehicleId || null,
      workFrontId: workFrontId || null,
      applyToKept,
    };
    try {
      let res;
      try {
        res = await api.put<Result>('/assignments/work-days', body);
      } catch (err) {
        // Fora da lei: mostra os riscos e só grava se o gestor assumir, com justificativa.
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, row.driver.name);
        if (!note) return;
        res = await api.put<Result>('/assignments/work-days', { ...body, acceptRisk: true, riskNote: note });
      }
      const r = res.data;
      const parts = [
        r.created ? `${r.created} ${r.created === 1 ? 'dia de trabalho incluído' : 'dias de trabalho incluídos'}` : null,
        r.removed ? `${r.removed} ${r.removed === 1 ? 'dia virou folga' : 'dias viraram folga'}` : null,
        r.updated ? `${r.updated} ${r.updated === 1 ? 'dia com horário atualizado' : 'dias com horário atualizado'}` : null,
      ].filter(Boolean);
      notify(parts.length ? `${row.driver.name}: ${parts.join(', ')}.` : 'Nada mudou.', parts.length ? 'success' : 'info');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar os dias de trabalho.'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Tira o colaborador da escala do mês: apaga os dias de trabalho e as marcas de ausência do período (com os dias que
   * já passaram só se a caixinha estiver marcada). Sem nada no mês, ele sai da grade.
   */
  async function removeFromSchedule() {
    const first = from ?? days[0];
    const last = days[days.length - 1];
    const period = from ? `de ${Number(first.slice(8))}/${first.slice(5, 7)} até o fim do mês` : `de ${monthLabel} inteiro`;
    const ok = await confirmAction({
      title: `Remover ${row.driver.name} da escala?`,
      message: `Os dias de trabalho e as ausências marcadas (férias, atestado...) ${period} saem da escala.${from ? ' Os dias que já passaram ficam como estão.' : ''} Os outros meses não mudam.`,
      confirmLabel: 'Remover da escala',
      danger: true,
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      const [work] = await Promise.all([
        api.post<{ removed: number }>('/assignments/bulk', { driverId: row.driver.id, from: first, to: last, weekdays: [0, 1, 2, 3, 4, 5, 6], clear: true }),
        api.put('/assignments/mark', { driverId: row.driver.id, from: first, to: last, code: null }),
      ]);
      const n = work.data.removed;
      notify(`${row.driver.name} saiu da escala${n ? ` (${n} ${n === 1 ? 'dia de trabalho apagado' : 'dias de trabalho apagados'})` : ''}.`, 'success');
      (onRemoved ?? onSaved)();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível remover da escala.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Dias de trabalho de {row.driver.name}</DialogTitle>
          <DialogDescription>
            Clique nos dias de {monthLabel} para marcar trabalho ou folga. Para começar rápido, preencha pelo ciclo da escala e depois acerte os dias diferentes.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-slate-50 p-3">
            <div className="space-y-1">
              <Label htmlFor="wd-scale" className="text-xs">Escala</Label>
              <select id="wd-scale" className={`${selectClass} min-w-[7rem]`} value={scale} onChange={(e) => setScale(e.target.value)}>
                {cycleScales.map((s) => <option key={s.code} value={s.code}>{s.code.replace('X', 'x')}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="wd-first" className="text-xs">1º dia de trabalho do ciclo</Label>
              <Input id="wd-first" type="date" className="w-44 bg-white" value={firstWork} min={days[0]} max={days[days.length - 1]} onChange={(e) => setFirstWork(e.target.value)} />
            </div>
            <Button type="button" variant="outline" disabled={!cycle || !firstWork} onClick={() => cycle && fill((d) => cycleDays([d], cycle, firstWork).length > 0)}>
              <Repeat className="mr-2 h-4 w-4" aria-hidden="true" />Preencher pelo ciclo
            </Button>
            <Button type="button" variant="ghost" onClick={() => fill((d) => weekday(d) >= 1 && weekday(d) <= 5)}>
              <CalendarDays className="mr-2 h-4 w-4" aria-hidden="true" />Seg a sex
            </Button>
            <Button type="button" variant="ghost" onClick={() => fill(() => false)}>
              <Eraser className="mr-2 h-4 w-4" aria-hidden="true" />Tudo folga
            </Button>
          </div>

          <div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase text-slate-500">
              {WEEK.map((w) => <div key={w} className={w === 'Dom' || w === 'Sáb' ? 'text-rose-600' : ''}>{w}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1.5" role="group" aria-label="Dias do mês">
              {Array.from({ length: lead }, (_, i) => <div key={`pad-${i}`} />)}
              {days.map((d) => {
                const mark = row.marks?.[d];
                const on = work.has(d);
                const isLocked = locked(d);
                const changed = !isLocked && on !== initial.has(d);
                const cell = row.days[d];
                const label = mark ? mark.code : shownCode(options.legend, on ? (cell?.code || 'T') : 'F');
                const tone = mark
                  ? 'border-violet-200 bg-violet-50 text-violet-800'
                  : on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-500';
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on && !mark}
                    disabled={isLocked}
                    onClick={() => toggle(d)}
                    title={mark ? `Dia ${Number(d.slice(8))}: ausência ${mark.code} (mude no próprio dia da grade)` : isLocked ? `Dia ${Number(d.slice(8))}: já passou` : `Dia ${Number(d.slice(8))}: ${on ? 'trabalho' : 'folga'}${cell?.start && cell.end ? ` (${cell.start}–${cell.end})` : ''}`}
                    className={`relative flex h-14 flex-col items-center justify-center rounded-lg border text-sm transition ${tone} ${isLocked ? 'cursor-not-allowed opacity-50' : 'hover:ring-2 hover:ring-brand-500/40'} ${changed ? 'ring-2 ring-amber-400' : ''}`}
                  >
                    <span className="text-xs font-medium opacity-80">{Number(d.slice(8))}</span>
                    <span className="font-bold">{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span><strong className="text-slate-900">{workCount}</strong> dias de trabalho · <strong className="text-slate-900">{days.length - workCount - days.filter((d) => row.marks?.[d]).length}</strong> folgas</span>
              {(added.length > 0 || removed.length > 0) && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">Alterados (contorno amarelo): +{added.length} trabalho, +{removed.length} folga</span>}
              <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-violet-100 ring-1 ring-violet-200" />ausência (não muda aqui)</span>
            </div>
            {from && (
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} />
                Ajustar também os dias que já passaram
              </label>
            )}
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium text-slate-800">Horário dos dias de trabalho novos</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1"><Label htmlFor="wd-start" className="text-xs">Início</Label><Input id="wd-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="wd-end" className="text-xs">Fim</Label><Input id="wd-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="wd-break-start" className="text-xs">Almoço: início</Label><Input id="wd-break-start" type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="wd-break-end" className="text-xs">Almoço: fim</Label><Input id="wd-break-end" type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wd-vehicle" className="text-xs">Veículo (opcional)</Label>
                <select id="wd-vehicle" className={selectClass} value={vehicleId} onChange={(e) => { setVehicleId(e.target.value); setWorkFrontId(''); }}>
                  <option value="">Sem veículo</option>
                  {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wd-front" className="text-xs">Frente de trabalho (opcional)</Label>
                <select id="wd-front" className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)} disabled={!fronts.length}>
                  <option value="">{fronts.length ? 'Sem frente' : 'Sem frentes'}</option>
                  {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={applyToKept} onChange={(e) => setApplyToKept(e.target.checked)} />
              <span>Usar também nos dias que já tinham escala<span className="block text-xs text-slate-500">Desmarcado: os dias que já eram de trabalho mantêm o horário, o veículo e a frente que têm.</span></span>
            </label>
            <p className="text-xs text-slate-500">Antes de gravar, o sistema confere a lei com o mês como vai ficar: folgas por semana, dias seguidos, descanso entre jornadas e horas.</p>
          </div>
        </div>

        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-col gap-1 sm:flex-row">
            <Button type="button" variant="ghost" className="text-rose-700 hover:bg-rose-50 hover:text-rose-800" onClick={() => void removeFromSchedule()} disabled={saving}>
              <UserMinus className="mr-2 h-4 w-4" aria-hidden="true" />Remover da escala
            </Button>
            {onWeekdays && <Button type="button" variant="ghost" onClick={onWeekdays} disabled={saving}>Aplicar por dia da semana</Button>}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void save()} disabled={saving}>{saving ? 'Salvando…' : 'Salvar dias de trabalho'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}
