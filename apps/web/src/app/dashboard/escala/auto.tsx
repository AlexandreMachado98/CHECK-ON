'use client';

import { useMemo, useState } from 'react';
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
interface Front { id: string; name: string; unitId: string }
type Hours = { start: string; end: string };

export function AutoDialog({ month, monthLabel, people, scales, fronts = [], units = [], onClose, onSaved }: { month: string; monthLabel: string; people: Person[]; scales: WorkScale[]; fronts?: Front[]; units?: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [frontId, setFrontId] = useState('');
  // Quem trabalhou na frente nos últimos 60 dias ou já está nela no mês (vem primeiro na lista).
  const [members, setMembers] = useState<string[] | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(false);
  // Jornada de cada colaborador; quem não tem uma própria usa a jornada padrão.
  const [hours, setHours] = useState<Record<string, Hours>>({});
  const drivers = useMemo(() => {
    const list = people.filter((p) => !p.isRelief);
    if (!members) return list;
    const inFront = new Set(members);
    return [...list.filter((p) => inFront.has(p.id)), ...list.filter((p) => !inFront.has(p.id))];
  }, [people, members]);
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

  async function chooseFront(id: string) {
    setFrontId(id);
    if (!id) { setMembers(null); return; }
    setLoadingMembers(true);
    try {
      const ids = (await api.get<{ driverIds: string[] }>('/assignments/front-members', { params: { workFrontId: id, month } })).data.driverIds;
      const valid = ids.filter((x) => people.some((p) => p.id === x && !p.isRelief));
      setMembers(valid);
      setPicked(valid);
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível buscar quem trabalha nesta frente.'));
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }

  function setOwnHours(id: string, field: keyof Hours, value: string) {
    setHours((all) => ({ ...all, [id]: { ...(all[id] ?? { start, end }), [field]: value } }));
  }

  async function run() {
    if (!picked.length) return setError('Escolha pelo menos um motorista.');
    setBusy(true);
    setError('');
    let saved = false;
    const shifts = picked.map((id) => ({ driverId: id, ...(hours[id] ?? { start, end }) }));
    const bad = shifts.find((s) => !s.start || !s.end);
    if (bad) {
      setBusy(false);
      return setError(`Informe o início e o fim da jornada de ${people.find((p) => p.id === bad.driverId)?.name ?? 'todos'}.`);
    }
    const body = { month, driverIds: picked, defaultScale: scale, shiftStart: start, shiftEnd: end, spread, shifts, ...(frontId ? { workFrontId: frontId } : {}) };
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
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Escala automática de {monthLabel}</DialogTitle>
          <DialogDescription>Escolha a frente de trabalho, marque quem trabalha nela e defina a jornada de cada um. O sistema monta o mês pela escala de cada colaborador, espalha as folgas e confere a lei. Só os dias vazios são preenchidos.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="space-y-1.5">
              <Label htmlFor="auto-front" className="text-xs">Frente de trabalho</Label>
              <select id="auto-front" className={selectClass} value={frontId} onChange={(e) => void chooseFront(e.target.value)} disabled={!fronts.length}>
                <option value="">{fronts.length ? 'Manter a frente de cada um' : 'Nenhuma frente cadastrada'}</option>
                {fronts.map((f) => <option key={f.id} value={f.id}>{f.name}{units.length > 1 ? ` · ${units.find((u) => u.id === f.unitId)?.name ?? ''}` : ''}</option>)}
              </select>
              {frontId && <p className="text-xs text-slate-500">{loadingMembers ? 'Buscando quem trabalha nesta frente…' : members?.length ? `${members.length} colaborador${members.length === 1 ? '' : 'es'} desta frente já marcado${members.length === 1 ? '' : 's'} (escalados nela nos últimos 60 dias). Marque outros se precisar.` : 'Ninguém escalado nesta frente nos últimos 60 dias: marque quem vai trabalhar nela.'}</p>}
            </div>
            <p className="text-xs font-medium text-slate-700">Colaboradores e jornada ({picked.length})</p>
            <div className="flex gap-3 text-xs">
              <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setPicked(drivers.map((d) => d.id))}>Todos</button>
              <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setPicked(drivers.filter((d) => !d.scheduled).map((d) => d.id))}>Só quem está sem escala</button>
              <button type="button" className="font-semibold text-slate-600 hover:underline" onClick={() => setPicked([])}>Nenhum</button>
            </div>
            <div className="max-h-80 divide-y overflow-y-auto rounded-lg border">
              {drivers.map((d) => {
                const on = picked.includes(d.id);
                const h = hours[d.id] ?? { start, end };
                const inFront = members?.includes(d.id);
                return (
                  <div key={d.id} className={`px-2 py-1.5 ${on ? '' : 'opacity-70'}`}>
                    <label className="flex min-w-0 items-center gap-2 text-sm text-slate-800">
                      <input type="checkbox" checked={on} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, d.id] : all.filter((x) => x !== d.id)))} />
                      <span className="min-w-0">
                        <span className="block truncate">{d.name}</span>
                        <span className="block text-[11px] text-slate-500">{[inFront ? 'desta frente' : null, d.workScale, d.scheduled ? 'já tem dias no mês' : null].filter(Boolean).join(' · ')}</span>
                      </span>
                    </label>
                    {on && (
                      <span className="mt-1 flex items-center gap-1 pl-6">
                        <span className="mr-1 text-[11px] text-slate-500">Jornada</span>
                        <Input type="time" aria-label={`Início da jornada de ${d.name}`} value={h.start} onChange={(e) => setOwnHours(d.id, 'start', e.target.value)} className="h-7 w-28 px-1.5 text-xs" />
                        <span className="text-xs text-slate-400">–</span>
                        <Input type="time" aria-label={`Fim da jornada de ${d.name}`} value={h.end} onChange={(e) => setOwnHours(d.id, 'end', e.target.value)} className="h-7 w-28 px-1.5 text-xs" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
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
                <Label htmlFor="auto-start" className="text-xs">Jornada padrão: início</Label>
                <Input id="auto-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auto-end" className="text-xs">Fim</Label>
                <Input id="auto-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
            </div>
            <div className="-mt-1 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500">Vale para quem você não mudou na lista.</p>
              <button type="button" className="shrink-0 text-xs font-semibold text-brand-700 hover:underline" onClick={() => setHours({})}>Aplicar a todos</button>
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
