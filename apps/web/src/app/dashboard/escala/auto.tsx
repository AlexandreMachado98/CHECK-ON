'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { legalRiskOf, useLegalRisk, type LegalIssue, type LegalRule } from './legal';
import { selectClass } from './extra-shifts';
import type { WorkScale } from './sheet';

interface Person { id: string; name: string; workScale?: string | null; isRelief?: boolean; scheduled: boolean }
type Result = { drivers: number; days: number; blocked: { id: string; name: string; issues: LegalIssue[] }[]; rules: LegalRule[] };

/**
 * Escala automática: o sistema monta o mês dos motoristas escolhidos pela escala de cada um (ou a padrão), com as
 * folgas espalhadas (ou no fim de semana), o posto de cada um e a conferência da lei. Pode montar os folguistas
 * em seguida. Só preenche os dias vazios.
 */
export function AutoDialog({ month, monthLabel, people, scales, onClose, onSaved }: { month: string; monthLabel: string; people: Person[]; scales: WorkScale[]; onClose: () => void; onSaved: () => void }) {
  const drivers = people.filter((p) => !p.isRelief);
  const [picked, setPicked] = useState<string[]>(drivers.filter((p) => !p.scheduled).map((p) => p.id));
  const [scale, setScale] = useState('5X2');
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('16:00');
  const [spread, setSpread] = useState(true);
  const [withRelief, setWithRelief] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();
  const hasRelief = people.some((p) => p.isRelief);

  async function run() {
    if (!picked.length) return setError('Escolha pelo menos um motorista.');
    setBusy(true);
    setError('');
    let saved = false;
    const body = { month, driverIds: picked, defaultScale: scale, shiftStart: start, shiftEnd: end, spread };
    try {
      const r = (await api.post<Result>('/assignments/auto', body)).data;
      saved = true;
      let days = r.days;
      let count = r.drivers;
      let left = r.blocked;
      let note: string | null = null;
      if (left.length) {
        const issues = left.flatMap((b) => b.issues.map((i) => ({ ...i, message: `${b.name} — ${i.message}` })));
        note = await legal.ask({ code: 'LEGAL_RISK', message: 'A escala automática deixa estes motoristas fora da lei.', issues, rules: r.rules }, left.map((b) => b.name).join(', '));
        if (note) {
          const again = (await api.post<Result>('/assignments/auto', { ...body, driverIds: left.map((b) => b.id), acceptRisk: true, riskNote: note })).data;
          days += again.days;
          count += again.drivers;
          left = again.blocked;
        }
      }
      // Folguistas: montados depois, nas folgas que acabaram de ser definidas.
      let reliefDays = 0;
      if (withRelief && hasRelief) {
        const list = (await api.get<{ relief: { id: string; name: string; covers: unknown[] }[] }>('/assignments/relief')).data.relief.filter((x) => x.covers.length);
        for (const rel of list) {
          const plan = { driverId: rel.id, month, apply: true };
          try {
            reliefDays += (await api.post<{ saved?: number }>('/assignments/relief/plan', plan)).data.saved ?? 0;
          } catch (err) {
            const risk = legalRiskOf(err);
            if (!risk) throw err;
            const why = note ?? (await legal.ask(risk, rel.name));
            if (why) reliefDays += (await api.post<{ saved?: number }>('/assignments/relief/plan', { ...plan, acceptRisk: true, riskNote: why })).data.saved ?? 0;
          }
        }
      }
      if (!days && !reliefDays && !left.length) notify(`Nada a preencher: os dias de ${monthLabel} já estão na escala.`, 'info');
      else notify(`Escala automática: ${days} ${days === 1 ? 'dia' : 'dias'} para ${count} ${count === 1 ? 'motorista' : 'motoristas'}${reliefDays ? ` e ${reliefDays} de folguista` : ''}.${left.length ? ` Ficaram de fora: ${left.map((b) => b.name).join(', ')}.` : ''}`, left.length ? 'info' : 'success');
      onSaved();
    } catch (err) {
      // A primeira parte já foi gravada (ex.: falhou só o folguista): avisa e recarrega a grade.
      if (saved) {
        notify(`A escala foi gerada, mas parte não deu certo: ${apiErrorMessage(err, 'erro ao montar os folguistas')}`);
        onSaved();
        return;
      }
      setError(apiErrorMessage(err, 'Não foi possível gerar a escala.'));
    } finally {
      setBusy(false);
    }
  }

  const chosen = scales.find((x) => x.code === scale);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Escala automática de {monthLabel}</DialogTitle>
          <DialogDescription>O sistema monta o mês pela escala de cada motorista, espalha as folgas e confere a lei. Turno, veículo e frente vêm do último dia de cada um na escala. Só os dias vazios são preenchidos.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium text-slate-700">Motoristas ({picked.length})</legend>
            <div className="flex gap-3 text-xs">
              <button type="button" className="font-semibold text-emerald-700 hover:underline" onClick={() => setPicked(drivers.map((d) => d.id))}>Todos</button>
              <button type="button" className="font-semibold text-emerald-700 hover:underline" onClick={() => setPicked(drivers.filter((d) => !d.scheduled).map((d) => d.id))}>Só quem está sem escala</button>
              <button type="button" className="font-semibold text-slate-600 hover:underline" onClick={() => setPicked([])}>Nenhum</button>
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border p-2">
              {drivers.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={picked.includes(d.id)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, d.id] : all.filter((x) => x !== d.id)))} />
                  {d.name}
                  <span className="text-xs text-slate-500">{d.workScale ? `· ${d.workScale}` : ''}{d.scheduled ? ' · já tem dias no mês' : ''}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="auto-scale" className="text-xs">Escala de quem não tem uma escolhida</Label>
              <select id="auto-scale" className={selectClass} value={scale} onChange={(e) => setScale(e.target.value)}>
                {scales.map((x) => <option key={x.code} value={x.code}>{x.label}{x.until ? ' (até 15/12/2026)' : ''}</option>)}
              </select>
              {chosen && <p className="text-xs text-slate-500">{chosen.note}</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="auto-start" className="text-xs">Turno padrão: início</Label>
                <Input id="auto-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auto-end" className="text-xs">Fim</Label>
                <Input id="auto-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
            </div>
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-medium text-slate-700">Folgas</legend>
              <label className="flex items-start gap-2 text-sm text-slate-800"><input type="radio" name="spread" checked={spread} onChange={() => setSpread(true)} className="mt-1" /><span>Espalhadas na semana<span className="block text-xs text-slate-500">Operação todos os dias: cada motorista folga num dia diferente.</span></span></label>
              <label className="flex items-start gap-2 text-sm text-slate-800"><input type="radio" name="spread" checked={!spread} onChange={() => setSpread(false)} className="mt-1" /><span>No fim de semana<span className="block text-xs text-slate-500">Escalas semanais (5x2, 4x3, 6x1) folgam no sábado e domingo.</span></span></label>
            </fieldset>
            {hasRelief && (
              <label className="flex items-start gap-2 text-sm text-slate-800">
                <input type="checkbox" checked={withRelief} onChange={(e) => setWithRelief(e.target.checked)} className="mt-1" />
                <span>Montar também os folguistas<span className="block text-xs text-slate-500">Depois de gerar, cada folguista cobre as folgas do grupo dele.</span></span>
              </label>
            )}
          </div>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button type="button" onClick={run} disabled={busy || !picked.length}>{busy ? 'Gerando…' : 'Gerar escala'}</Button>
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}
