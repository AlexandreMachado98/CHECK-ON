'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { legalRiskOf, useLegalRisk } from './legal';
import { BASE_CODES } from './sheet';

const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', weekday: 'short', timeZone: 'UTC' });

type Person = { id: string; name: string; scheduled: boolean };

/** Colaboradores da linha clicada (todos marcados) e o dia a partir do qual a mudança vale. */
function PeopleAndFrom({ people, picked, setPicked, days, from, setFrom }: { people: Person[]; picked: string[]; setPicked: (f: (all: string[]) => string[]) => void; days: string[]; from: string; setFrom: (d: string) => void }) {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="grid-from" className="text-xs">A partir de</Label>
        <select id="grid-from" className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)}>
          {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-slate-700">Colaboradores</legend>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border p-2">
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, p.id] : all.filter((x) => x !== p.id)))} />
              {p.name}{!p.scheduled && <span className="text-xs text-slate-500">· sem escala no mês</span>}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

/** FROTA PLACA: o veículo dos colaboradores nos dias de escala (ou sem veículo). Confere veículo com dois motoristas. */
export function VehicleDialog({ people, vehicles, days, month, onClose, onSaved }: { people: Person[]; vehicles: { id: string; label: string }[]; days: string[]; month: string; onClose: () => void; onSaved: () => void }) {
  const [vehicleId, setVehicleId] = useState('');
  const [from, setFrom] = useState(days[0]);
  const [picked, setPicked] = useState(people.filter((p) => p.scheduled).map((p) => p.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (!picked.length) return setError('Escolha pelo menos um colaborador.');
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/assignments/vehicle', { driverIds: picked, month, from, vehicleId: vehicleId || null });
      notify(data.days ? `${data.vehicle ?? 'Sem veículo'}: ${data.days} ${data.days === 1 ? 'dia atualizado' : 'dias atualizados'}.${data.frontsCleared ? ` A frente saiu de ${data.frontsCleared} ${data.frontsCleared === 1 ? 'dia' : 'dias'} por ser de outro contrato.` : ''}` : 'Nenhum dia de escala nesse período.', data.days ? 'success' : 'info');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível trocar o veículo.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Frota e placa</DialogTitle>
          <DialogDescription>Troca o veículo nos dias de escala do mês. Horários e folgas continuam iguais.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="grid-vehicle" className="text-xs">Veículo</Label>
          <select id="grid-vehicle" className={selectClass} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">Sem veículo</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </div>
        <PeopleAndFrom people={people} picked={picked} setPicked={setPicked} days={days} from={from} setFrom={setFrom} />
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar veículo'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PRESETS = [
  { id: 'D', label: 'Diurno', start: '07:00', end: '16:00' },
  { id: 'N', label: 'Noturno', start: '22:00', end: '06:00' },
  { id: 'D12', label: 'Diurno 12 h', start: '07:00', end: '19:00' },
  { id: 'N12', label: 'Noturno 12 h', start: '19:00', end: '07:00' },
  { id: 'X', label: 'Personalizado', start: '', end: '' },
];

/** TURNO: o horário dos colaboradores nos dias de escala. A lei é conferida (fora da lei só com o risco assumido). */
export function ShiftDialog({ people, days, month, onClose, onSaved }: { people: Person[]; days: string[]; month: string; onClose: () => void; onSaved: () => void }) {
  const [preset, setPreset] = useState('D');
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const [from, setFrom] = useState(days[0]);
  const [picked, setPicked] = useState(people.filter((p) => p.scheduled).map((p) => p.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();
  function choose(id: string) {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p && p.start) { setStart(p.start); setEnd(p.end); }
  }
  async function save() {
    if (!picked.length) return setError('Escolha pelo menos um colaborador.');
    if (!start || !end) return setError('Informe o início e o fim do turno.');
    setSaving(true);
    setError('');
    const body = { driverIds: picked, month, from, start, end };
    try {
      let res;
      try {
        res = await api.put('/assignments/shift', body);
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, people.filter((p) => picked.includes(p.id)).map((p) => p.name).join(', '));
        if (!note) return;
        res = await api.put('/assignments/shift', { ...body, acceptRisk: true, riskNote: note });
      }
      notify(res.data.days ? `Turno ${start}–${end}: ${res.data.days} ${res.data.days === 1 ? 'dia atualizado' : 'dias atualizados'}.` : 'Nenhum dia de escala nesse período.', res.data.days ? 'success' : 'info');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível trocar o turno.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Turno</DialogTitle>
          <DialogDescription>Troca o horário nos dias de escala do mês. O sistema confere a lei (jornada, descanso de 11 h e horas da semana).</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => choose(p.id)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${preset === p.id ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
              {p.label}{p.start ? ` ${p.start}–${p.end}` : ''}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="grid-start" className="text-xs">Início</Label>
            <Input id="grid-start" type="time" value={start} onChange={(e) => { setStart(e.target.value); setPreset('X'); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="grid-end" className="text-xs">Fim</Label>
            <Input id="grid-end" type="time" value={end} onChange={(e) => { setEnd(e.target.value); setPreset('X'); }} />
          </div>
        </div>
        <PeopleAndFrom people={people} picked={picked} setPicked={setPicked} days={days} from={from} setFrom={setFrom} />
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar turno'}</Button>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

const BASE_LABELS: Record<string, string> = {
  F: 'Folga',
  T: 'Trabalho (sem horário informado)',
  D: 'Turno diurno',
  N: 'Turno noturno (maior parte entre 22 h e 5 h)',
  DN: 'Turno diurno/noturno (vira a meia-noite)',
};

/** Legenda da escala: muda a descrição das siglas e acrescenta siglas próprias da empresa. Vale para todos os meses. */
export function LegendDialog({ legend, monthCodes, onClose, onSaved }: { legend: { code: string; label: string }[]; monthCodes: string[]; onClose: () => void; onSaved: () => void }) {
  const saved = new Map(legend.map((i) => [i.code, i.label]));
  const initial = [
    ...BASE_CODES.map((code) => ({ code, label: saved.get(code) ?? BASE_LABELS[code], fixed: true })),
    ...monthCodes.filter((c) => !BASE_CODES.includes(c)).map((code) => ({ code, label: saved.get(code) ?? '', fixed: true })),
    ...legend.filter((i) => !BASE_CODES.includes(i.code) && !monthCodes.includes(i.code)).map((i) => ({ ...i, fixed: false })),
  ];
  const [items, setItems] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: number, patch: Partial<{ code: string; label: string }>) => setItems((all) => all.map((it, i) => (i === k ? { ...it, ...patch } : it)));
  async function save() {
    setSaving(true);
    setError('');
    try {
      // Só vai o que difere do padrão (sigla padrão com o texto padrão não precisa ser gravada).
      const out = items
        .map((i) => ({ code: i.code.trim().toUpperCase(), label: i.label.trim() }))
        .filter((i) => i.code && i.label && BASE_LABELS[i.code] !== i.label);
      await api.put('/assignments/legend', { items: out });
      notify('Legenda salva.', 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar a legenda.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Legenda da escala</DialogTitle>
          <DialogDescription>Mude a descrição das siglas ou acrescente siglas da sua empresa. Vale para a tela e a impressão, em todos os meses.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {items.map((it, k) => (
            <div key={k} className="flex items-center gap-2">
              <Input aria-label="Sigla" className="w-20 shrink-0 font-semibold uppercase" maxLength={8} value={it.code} disabled={it.fixed} onChange={(e) => set(k, { code: e.target.value })} />
              <Input aria-label={`Descrição de ${it.code || 'nova sigla'}`} maxLength={120} value={it.label} onChange={(e) => set(k, { label: e.target.value })} />
              {!it.fixed && <Button type="button" variant="ghost" size="sm" className="shrink-0 text-rose-700" onClick={() => setItems((all) => all.filter((_, i) => i !== k))}>Tirar</Button>}
            </div>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setItems((all) => [...all, { code: '', label: '', fixed: false }])}>Acrescentar sigla</Button>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar legenda'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
