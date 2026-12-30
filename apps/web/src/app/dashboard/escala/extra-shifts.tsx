'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, UserPlus, X } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { legalRiskOf, useLegalRisk } from './legal';

export interface ScheduleOptions { vehicles: { id: string; label: string; unitId: string }[]; fronts: { id: string; name: string; unitId: string }[] }
interface ExtraShift {
  id: string;
  day: string;
  driver: { id: string; name: string; matricula: string | null };
  workFront: { id: string; name: string } | null;
  reasonLabel: string;
  authorizerName: string;
  note: string | null;
}
interface Candidate {
  id: string;
  name: string;
  matricula: string | null;
  jobTitle: string | null;
  usualFront: string | null;
  scheduled: { front: string | null; vehicle: string | null; destination: string | null; start: string | null; end: string | null } | null;
  legal: { errors: string[]; alerts: string[] } | null;
}

export const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const fmtDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const changed = () => window.dispatchEvent(new Event('extra-shifts-changed'));

/** Veículo e frente (só as frentes do contrato do veículo). */
function VehicleFront({ options, vehicleId, setVehicleId, workFrontId, setWorkFrontId, idPrefix }: { options: ScheduleOptions; vehicleId: string; setVehicleId: (v: string) => void; workFrontId: string; setWorkFrontId: (v: string) => void; idPrefix: string }) {
  const vehicle = options.vehicles.find((v) => v.id === vehicleId);
  const fronts = options.fronts.filter((f) => !vehicle || f.unitId === vehicle.unitId);
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-vehicle`} className="text-xs">Veículo</Label>
        <select id={`${idPrefix}-vehicle`} className={selectClass} value={vehicleId} onChange={(e) => {
          const next = options.vehicles.find((v) => v.id === e.target.value);
          if (next && options.fronts.find((f) => f.id === workFrontId)?.unitId !== next.unitId) setWorkFrontId('');
          setVehicleId(e.target.value);
        }}>
          <option value="">Sem veículo</option>
          {options.vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-front`} className="text-xs">Frente de trabalho</Label>
        <select id={`${idPrefix}-front`} className={selectClass} value={workFrontId} onChange={(e) => setWorkFrontId(e.target.value)}>
          <option value="">Sem frente</option>
          {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
    </>
  );
}

/**
 * Avisos do app: colaborador de folga que foi chamado para trabalhar (com quem liberou). O gestor confirma (o dia entra
 * na escala, com a conferência legal) ou recusa.
 */
export function ExtraShiftsPanel({ options, onChanged }: { options: ScheduleOptions; onChanged: () => void }) {
  const [items, setItems] = useState<ExtraShift[]>([]);
  const [confirming, setConfirming] = useState<ExtraShift | null>(null);
  const [rejecting, setRejecting] = useState<ExtraShift | null>(null);

  const load = useCallback(() => {
    api.get<ExtraShift[]>('/assignments/extra-shifts').then((res) => setItems(res.data)).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    window.addEventListener('extra-shifts-changed', load);
    return () => window.removeEventListener('extra-shifts-changed', load);
  }, [load]);

  if (!items.length) return null;
  const done = () => {
    setConfirming(null);
    setRejecting(null);
    changed();
    onChanged();
  };

  return (
    <Card className="border-amber-300 bg-amber-50/60">
      <CardContent className="space-y-3 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-amber-950">
          <BellRing className="h-4 w-4" aria-hidden="true" />
          {items.length === 1 ? '1 colaborador avisou pelo app que trabalha fora da escala' : `${items.length} colaboradores avisaram pelo app que trabalham fora da escala`}
        </p>
        <ul className="divide-y divide-amber-200 rounded-lg border border-amber-200 bg-white">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-slate-900">{item.driver.name} <span className="font-normal text-slate-500">· {fmtDay(item.day)}</span></p>
                <p className="text-slate-700">{item.reasonLabel}, liberado por <strong>{item.authorizerName}</strong>{item.workFront ? ` · ${item.workFront.name}` : ''}</p>
                {item.note && <p className="text-xs text-slate-500">{item.note}</p>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="text-rose-700" onClick={() => setRejecting(item)}><X className="mr-1 h-4 w-4" aria-hidden="true" />Recusar</Button>
                <Button size="sm" onClick={() => setConfirming(item)}><Check className="mr-1 h-4 w-4" aria-hidden="true" />Confirmar na escala</Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
      {confirming && <ConfirmDialog item={confirming} options={options} onClose={() => setConfirming(null)} onDone={done} />}
      {rejecting && <RejectDialog item={rejecting} onClose={() => setRejecting(null)} onDone={done} />}
    </Card>
  );
}

function ConfirmDialog({ item, options, onClose, onDone }: { item: ExtraShift; options: ScheduleOptions; onClose: () => void; onDone: () => void }) {
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const [vehicleId, setVehicleId] = useState('');
  // A frente do aviso só vem marcada se ainda estiver ativa (senão a confirmação daria "frente não encontrada").
  const [workFrontId, setWorkFrontId] = useState(options.fronts.some((f) => f.id === item.workFront?.id) ? item.workFront!.id : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();

  async function save() {
    setSaving(true);
    setError('');
    const body = { shiftStart: start || null, shiftEnd: end || null, vehicleId: vehicleId || null, workFrontId: workFrontId || null };
    try {
      try {
        await api.post(`/assignments/extra-shifts/${item.id}/confirm`, body);
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, item.driver.name);
        if (!note) return;
        await api.post(`/assignments/extra-shifts/${item.id}/confirm`, { ...body, acceptRisk: true, riskNote: note });
      }
      notify(`${item.driver.name} entrou na escala de ${fmtDay(item.day)}.`, 'success');
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível confirmar.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Confirmar {item.driver.name} na escala</DialogTitle>
          <DialogDescription>{fmtDay(item.day)} · {item.reasonLabel}, liberado por {item.authorizerName}. O sistema confere a lei antes de gravar.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="extra-start" className="text-xs">Início do turno</Label>
            <Input id="extra-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="extra-end" className="text-xs">Fim do turno</Label>
            <Input id="extra-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <VehicleFront options={options} vehicleId={vehicleId} setVehicleId={setVehicleId} workFrontId={workFrontId} setWorkFrontId={setWorkFrontId} idPrefix="extra" />
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Confirmar na escala'}</Button>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

function RejectDialog({ item, onClose, onDone }: { item: ExtraShift; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setSaving(true);
    setError('');
    try {
      await api.post(`/assignments/extra-shifts/${item.id}/reject`, { note: note.trim() || null });
      notify('Aviso recusado. O colaborador vê no app.', 'success');
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível recusar.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recusar o aviso de {item.driver.name}</DialogTitle>
          <DialogDescription>O colaborador vê no app que o trabalho de {fmtDay(item.day)} não foi confirmado.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="extra-reject" className="text-xs">Motivo (aparece no app)</Label>
          <Input id="extra-reject" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button variant="destructive" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Recusar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Cobrir falta ou reforçar uma frente: escolhe o dia, a frente e o turno; a lista mostra todos os colaboradores, com
 * quem está de folga e dentro da lei primeiro (inclusive de outras frentes). Escolher abre o dia dele já preenchido.
 */
export function CoverDialog({ options, initialDay, onClose, onPick }: {
  options: ScheduleOptions;
  initialDay: string;
  onClose: () => void;
  onPick: (person: { id: string; name: string }, day: string, prefill: { start: string; end: string; vehicleId: string; workFrontId: string }) => void;
}) {
  const [day, setDay] = useState(initialDay);
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const [vehicleId, setVehicleId] = useState('');
  const [workFrontId, setWorkFrontId] = useState('');
  const [search, setSearch] = useState('');
  const [list, setList] = useState<Candidate[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .get<Candidate[]>('/assignments/candidates', { params: { day, ...(start && end ? { start, end } : {}) } })
        .then((res) => {
          if (!alive) return;
          setList(res.data);
          setError('');
        })
        .catch((err) => alive && setError(apiErrorMessage(err, 'Não foi possível carregar os colaboradores.')));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [day, start, end]);

  const q = search.trim().toLowerCase();
  const shown = (list ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.matricula ?? '').toLowerCase().includes(q));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cobrir falta ou adicionar colaborador</DialogTitle>
          <DialogDescription>Escolha o dia e o turno. Quem está de folga e pode trabalhar dentro da lei aparece primeiro, de qualquer frente.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="cover-day" className="text-xs">Dia</Label>
            <Input id="cover-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cover-start" className="text-xs">Início</Label>
            <Input id="cover-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cover-end" className="text-xs">Fim</Label>
            <Input id="cover-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <VehicleFront options={options} vehicleId={vehicleId} setVehicleId={setVehicleId} workFrontId={workFrontId} setWorkFrontId={setWorkFrontId} idPrefix="cover" />
        </div>
        <Input aria-label="Buscar colaborador ou matrícula" placeholder="Buscar colaborador ou matrícula" value={search} onChange={(e) => setSearch(e.target.value)} />
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <ul className="max-h-[320px] divide-y overflow-y-auto rounded-lg border">
          {!list ? (
            <li className="p-3 text-sm text-slate-500">Carregando…</li>
          ) : !shown.length ? (
            <li className="p-3 text-sm text-slate-500">Ninguém encontrado.</li>
          ) : shown.map((c) => {
            const status = c.scheduled
              ? { text: `Já escalado${c.scheduled.front ? ` em ${c.scheduled.front}` : ''}${c.scheduled.start ? ` (${c.scheduled.start}–${c.scheduled.end})` : ''}`, tone: 'bg-slate-100 text-slate-700' }
              : c.legal?.errors.length
                ? { text: 'De folga · fora da lei', tone: 'bg-rose-100 text-rose-800' }
                : c.legal?.alerts.length
                  ? { text: 'De folga · com atenção', tone: 'bg-amber-100 text-amber-900' }
                  : { text: 'De folga · pode cobrir', tone: 'bg-emerald-100 text-emerald-800' };
            const detail = c.legal?.errors[0] ?? c.legal?.alerts[0];
            return (
              <li key={c.id} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold text-slate-900">{c.name}{c.matricula && <span className="ml-1 font-normal text-slate-500">· {c.matricula}</span>}</p>
                  <p className="text-xs text-slate-500">{[c.jobTitle, c.usualFront ? `costuma ficar em ${c.usualFront}` : null].filter(Boolean).join(' · ') || 'Sem escala no mês'}</p>
                  {detail && <p className={`text-xs ${c.legal?.errors.length ? 'text-rose-700' : 'text-amber-800'}`}>{detail}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}>{status.text}</span>
                <Button size="sm" variant={c.scheduled ? 'outline' : 'default'} onClick={() => onPick({ id: c.id, name: c.name }, day, { start, end, vehicleId, workFrontId })}>
                  <UserPlus className="mr-1 h-4 w-4" aria-hidden="true" />{c.scheduled ? 'Mudar o dia' : 'Escalar'}
                </Button>
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
