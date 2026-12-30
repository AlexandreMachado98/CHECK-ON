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
import { COLOR_KEYS, KIND_LABEL, LEGEND_COLORS, SUGGESTED_CODES, isCustomCode, type LegendColor, type LegendItem, type LegendKind } from '@/lib/schedule-legend';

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
  T: 'Trabalho (T1, T2... = horários da legenda de turnos)',
};

type Draft = { code: string; label: string; kind: LegendKind; color: LegendColor; from?: string };
/** Sigla fixa (F, T) ou turno (T1...) com a sigla que aparece no lugar ([alias], vazio: a própria). */
type FixedDraft = { code: string; label: string; alias: string };
const cleanCode = (v: string) => v.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);

/**
 * Legenda da escala, em três partes: a descrição das siglas fixas (F e T), o nome dos turnos do mês (T1, T2...) e as
 * siglas da empresa (ausência ou trabalho, com cor), que depois marcam os dias na grade. Vale para todos os meses.
 */
export function LegendDialog({ legend, monthCodes, onClose, onSaved }: { legend: LegendItem[]; monthCodes: string[]; onClose: () => void; onSaved: () => void }) {
  const saved = new Map(legend.map((i) => [i.code, i]));
  const [fixed, setFixed] = useState<FixedDraft[]>(BASE_CODES.map((code) => ({ code, label: saved.get(code)?.label ?? BASE_LABELS[code], alias: saved.get(code)?.alias ?? '' })));
  const shiftCodesOfMonth = monthCodes.filter((c) => /^T\d+$/.test(c));
  const [shifts, setShifts] = useState<FixedDraft[]>(shiftCodesOfMonth.map((code) => ({ code, label: saved.get(code)?.label ?? '', alias: saved.get(code)?.alias ?? '' })));
  const [custom, setCustom] = useState<Draft[]>(
    // [from]: a sigla gravada; se o gestor trocar a sigla, os dias com a antiga passam para a nova.
    legend.filter((i) => isCustomCode(i.code)).map((i) => ({ code: i.code, label: i.label, kind: i.kind ?? 'AUSENCIA', color: i.color ?? 'cinza', from: i.code })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const setOne = (k: number, patch: Partial<Draft>) => setCustom((all) => all.map((it, i) => (i === k ? { ...it, ...patch } : it)));
  const taken = new Set(custom.map((c) => c.code.trim().toUpperCase()));
  const suggestions = SUGGESTED_CODES.filter((s) => !taken.has(s.code));

  async function save() {
    setSaving(true);
    setError('');
    try {
      const items = [
        // Sigla fixa com o texto padrão e sem outra sigla não precisa ser gravada.
        ...fixed.filter((i) => (i.label.trim() && i.label.trim() !== BASE_LABELS[i.code]) || (i.alias && i.alias !== i.code))
          .map((i) => ({ code: i.code, label: i.label.trim() || BASE_LABELS[i.code], alias: i.alias && i.alias !== i.code ? i.alias : null })),
        // Turno sem nome, mas com outra sigla, grava o horário como descrição (a sigla precisa de descrição).
        ...shifts.filter((i) => i.label.trim() || (i.alias && i.alias !== i.code))
          .map((i) => ({ code: i.code, label: i.label.trim() || `Turno ${i.code}`, alias: i.alias && i.alias !== i.code ? i.alias : null })),
        // Nomes e siglas de turno de outros meses continuam gravados.
        ...legend.filter((i) => /^T\d+$/.test(i.code) && !shiftCodesOfMonth.includes(i.code)).map((i) => ({ code: i.code, label: i.label, alias: i.alias ?? null })),
        ...custom.map((i) => ({ code: i.code.trim().toUpperCase(), label: i.label.trim(), kind: i.kind, color: i.color, from: i.from ?? null })).filter((i) => i.code || i.label),
      ];
      const bad = items.find((i) => !i.code || !i.label);
      if (bad) throw new Error(bad.code ? `Escreva a descrição da sigla ${bad.code}.` : 'Escreva a sigla de cada linha (até 8 letras ou números).');
      await api.put('/assignments/legend', { items });
      notify('Legenda salva.', 'success');
      onSaved();
    } catch (err) {
      setError(err instanceof Error && !('isAxiosError' in err) ? err.message : apiErrorMessage(err, 'Não foi possível salvar a legenda.'));
    } finally {
      setSaving(false);
    }
  }

  const swatch = (code: string, color: { bg: string; fg: string }) => (
    <span className="inline-flex h-9 w-14 shrink-0 items-center justify-center rounded-md text-sm font-bold" style={{ backgroundColor: color.bg, color: color.fg }}>{code || '—'}</span>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Legenda e siglas da escala</DialogTitle>
          <DialogDescription>Troque a sigla e a descrição de cada uma, dê nome aos turnos e crie siglas da empresa para marcar os dias (férias, atestado, treinamento…). Vale para a tela, a impressão e o app do colaborador, em todos os meses.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Siglas fixas</h3>
            <p className="text-xs text-slate-500">Troque a sigla se a empresa usa outra (ex.: FG para folga). Por dentro continua a mesma: nada muda nos dias já escalados.</p>
            {fixed.map((it, k) => (
              <div key={it.code} className="flex items-center gap-2">
                {swatch(it.alias || it.code, it.code === 'F' ? { bg: '#c7ccd3', fg: '#1e293b' } : { bg: '#a5d15a', fg: '#1f2a10' })}
                <Input aria-label={`Sigla no lugar de ${it.code}`} title={`Sigla no lugar de ${it.code}`} placeholder={it.code} className="w-24 shrink-0 font-semibold uppercase" maxLength={8} value={it.alias}
                  onChange={(e) => setFixed((all) => all.map((x, i) => (i === k ? { ...x, alias: cleanCode(e.target.value) } : x)))} />
                <Input aria-label={`Descrição de ${it.code}`} maxLength={120} value={it.label} onChange={(e) => setFixed((all) => all.map((x, i) => (i === k ? { ...x, label: e.target.value } : x)))} />
              </div>
            ))}
          </section>

          {shifts.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Turnos deste mês</h3>
              <p className="text-xs text-slate-500">Os horários saem da escala; aqui você troca a sigla (ex.: M para manhã) e dá um nome (ex.: Manhã, Noite). Sem nome, aparece só o horário.</p>
              {shifts.map((it, k) => (
                <div key={it.code} className="flex items-center gap-2">
                  {swatch(it.alias || it.code, { bg: '#a5d15a', fg: '#1f2a10' })}
                  <Input aria-label={`Sigla no lugar de ${it.code}`} title={`Sigla no lugar de ${it.code}`} placeholder={it.code} className="w-24 shrink-0 font-semibold uppercase" maxLength={8} value={it.alias}
                    onChange={(e) => setShifts((all) => all.map((x, i) => (i === k ? { ...x, alias: cleanCode(e.target.value) } : x)))} />
                  <Input aria-label={`Nome do turno ${it.code}`} placeholder="Nome do turno (opcional)" maxLength={120} value={it.label} onChange={(e) => setShifts((all) => all.map((x, i) => (i === k ? { ...x, label: e.target.value } : x)))} />
                </div>
              ))}
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Siglas da empresa</h3>
            <p className="text-xs text-slate-500">
              <strong className="font-semibold text-slate-700">Ausência</strong>: o dia fica sem trabalho e a escala automática pula esses dias (férias, atestado, falta).{' '}
              <strong className="font-semibold text-slate-700">Trabalho</strong>: dia de trabalho com outra sigla (treinamento, integração).
            </p>
            {custom.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-sm text-slate-500">Nenhuma sigla da empresa ainda. Use as sugestões abaixo ou acrescente uma.</p>}
            {custom.map((it, k) => (
              <div key={k} className="space-y-2 rounded-lg border border-slate-200 p-2.5">
                <div className="flex items-center gap-2">
                  {swatch(it.code.trim().toUpperCase(), LEGEND_COLORS[it.color])}
                  <Input aria-label="Sigla" title={it.from && it.from !== it.code.toUpperCase() ? `Era ${it.from}: os dias com ${it.from} passam para a nova sigla` : 'Sigla'} className="w-24 shrink-0 font-semibold uppercase" maxLength={8} value={it.code} onChange={(e) => setOne(k, { code: e.target.value.replace(/[^a-zA-Z0-9]/g, '') })} />
                  <Input aria-label={`Descrição de ${it.code || 'nova sigla'}`} placeholder="Descrição" maxLength={120} value={it.label} onChange={(e) => setOne(k, { label: e.target.value })} />
                  <Button type="button" variant="ghost" size="sm" className="shrink-0 text-rose-700" onClick={() => setCustom((all) => all.filter((_, i) => i !== k))}>Tirar</Button>
                </div>
                {it.from && it.code.trim() && it.from !== it.code.trim().toUpperCase() && (
                  <p className="pl-16 text-xs text-amber-800">Era {it.from}: ao salvar, os dias marcados com {it.from} passam para {it.code.trim().toUpperCase()}.</p>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-16">
                  <div role="radiogroup" aria-label={`Tipo da sigla ${it.code}`} className="inline-flex overflow-hidden rounded-md border border-slate-200 text-xs font-semibold">
                    {(['AUSENCIA', 'TRABALHO'] as LegendKind[]).map((kind) => (
                      <button key={kind} type="button" role="radio" aria-checked={it.kind === kind} onClick={() => setOne(k, { kind })}
                        className={`px-2.5 py-1 ${it.kind === kind ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{KIND_LABEL[kind]}</button>
                    ))}
                  </div>
                  <div role="radiogroup" aria-label={`Cor da sigla ${it.code}`} className="flex items-center gap-1.5">
                    {COLOR_KEYS.map((key) => (
                      <button key={key} type="button" role="radio" aria-checked={it.color === key} aria-label={LEGEND_COLORS[key].name} title={LEGEND_COLORS[key].name} onClick={() => setOne(k, { color: key })}
                        className={`h-6 w-6 rounded-full border border-slate-300 ${it.color === key ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`} style={{ backgroundColor: LEGEND_COLORS[key].bg }} />
                    ))}
                  </div>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCustom((all) => [...all, { code: '', label: '', kind: 'AUSENCIA', color: 'cinza' }])}>Acrescentar sigla</Button>
              {suggestions.length > 0 && <span className="text-xs text-slate-500">Sugestões:</span>}
              {suggestions.map((sg) => (
                <button key={sg.code} type="button" onClick={() => setCustom((all) => [...all, { ...sg }])} title={`${sg.label} (${KIND_LABEL[sg.kind].toLowerCase()})`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-0.5 pr-2.5 text-xs text-slate-700 hover:bg-slate-50">
                  <span className="rounded-full px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: LEGEND_COLORS[sg.color].bg, color: LEGEND_COLORS[sg.color].fg }}>{sg.code}</span>{sg.label}
                </button>
              ))}
            </div>
          </section>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar legenda'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
