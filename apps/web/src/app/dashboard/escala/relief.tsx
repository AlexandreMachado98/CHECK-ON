'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { IssueList, legalRiskOf, useLegalRisk, type LegalIssue, type LegalRule } from './legal';
import { selectClass } from './extra-shifts';

interface Driver { id: string; name: string; matricula: string | null; isRelief: boolean; reliefId: string | null }
interface ReliefList { relief: { id: string; name: string; covers: { id: string; name: string }[] }[]; drivers: Driver[] }
interface PlanDay { day: string; cover: { id: string; name: string } | null; uncovered: { id: string; name: string }[]; post: { start: string | null; end: string | null } | null; existing: boolean }
interface Plan {
  days: PlanDay[];
  summary: { covered: number; uncovered: number; existing: number; off: number; noSchedule: string[] };
  issues: LegalIssue[];
  rules: LegalRule[];
  saved?: number;
}

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const first = (name: string) => name.split(' ')[0];

/**
 * Folguistas: marca quem é folguista, escolhe os motoristas que ele cobre e monta a escala dele no mês nas folgas
 * do grupo (com prévia e a conferência da lei). A escala dos outros motoristas não muda.
 */
export function ReliefDialog({ month, monthLabel, onClose, onSaved }: { month: string; monthLabel: string; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<ReliefList | null>(null);
  const [driverId, setDriverId] = useState('');
  const [isRelief, setIsRelief] = useState(true);
  const [covers, setCovers] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();

  const pick = useCallback((list: ReliefList, id: string) => {
    setDriverId(id);
    const d = list.drivers.find((x) => x.id === id);
    setIsRelief(d ? d.isRelief || !list.relief.length : true);
    setCovers(list.drivers.filter((x) => x.reliefId === id).map((x) => x.id));
    setPlan(null);
  }, []);

  useEffect(() => {
    api
      .get<ReliefList>('/assignments/relief')
      .then((res) => {
        setData(res.data);
        const start = res.data.relief[0]?.id ?? '';
        if (start) pick(res.data, start);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar os motoristas.')));
  }, [pick]);

  async function saveGroup() {
    if (!driverId) return setError('Escolha o motorista.');
    setBusy(true);
    setError('');
    try {
      await api.put('/assignments/relief', { driverId, isRelief, covers: isRelief ? covers : [] });
      const res = await api.get<ReliefList>('/assignments/relief');
      setData(res.data);
      notify(isRelief ? `Grupo do folguista salvo: ${covers.length} ${covers.length === 1 ? 'motorista' : 'motoristas'}.` : 'O motorista deixou de ser folguista.', 'success');
      setPlan(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível salvar o grupo.'));
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    setBusy(true);
    setError('');
    try {
      setPlan((await api.post<Plan>('/assignments/relief/plan', { driverId, month })).data);
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível montar a prévia.'));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    setError('');
    const name = data?.drivers.find((d) => d.id === driverId)?.name ?? 'o folguista';
    try {
      let res;
      try {
        res = await api.post<Plan>('/assignments/relief/plan', { driverId, month, apply: true });
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, name);
        if (!note) return;
        res = await api.post<Plan>('/assignments/relief/plan', { driverId, month, apply: true, acceptRisk: true, riskNote: note });
      }
      notify(`${res.data.saved ?? 0} ${res.data.saved === 1 ? 'dia gravado' : 'dias gravados'} na escala de ${name}.`, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível gravar a escala do folguista.'));
    } finally {
      setBusy(false);
    }
  }

  const relief = data?.drivers.find((d) => d.id === driverId);
  const groupOf = (d: Driver) => (d.reliefId && d.reliefId !== driverId ? data?.drivers.find((x) => x.id === d.reliefId)?.name : null);
  const savedCovers = (data?.drivers ?? []).filter((x) => x.reliefId === driverId).map((x) => x.id).sort().join();
  const dirty = !!relief && (relief.isRelief !== isRelief || (isRelief && savedCovers !== [...covers].sort().join()));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Folguistas</DialogTitle>
          <DialogDescription>O folguista cobre as folgas de um grupo de motoristas, assumindo o posto (turno, veículo e frente) de quem folga. A escala dos outros não muda.</DialogDescription>
        </DialogHeader>

        {!data ? (
          <p className="text-sm text-slate-500">{error || 'Carregando…'}</p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="relief-driver" className="text-xs">Motorista</Label>
                <select id="relief-driver" className={selectClass} value={driverId} onChange={(e) => pick(data, e.target.value)}>
                  <option value="">Escolha…</option>
                  {data.drivers.map((d) => <option key={d.id} value={d.id}>{d.name}{d.isRelief ? ' (folguista)' : ''}</option>)}
                </select>
              </div>
              {driverId && (
                <>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                    <input type="checkbox" checked={isRelief} onChange={(e) => setIsRelief(e.target.checked)} />
                    É folguista
                  </label>
                  {isRelief && (
                    <fieldset className="space-y-1.5">
                      <legend className="text-xs font-medium text-slate-700">Cobre as folgas de</legend>
                      <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border p-2">
                        {data.drivers.filter((d) => d.id !== driverId && !d.isRelief).map((d) => (
                          <label key={d.id} className="flex items-center gap-2 text-sm text-slate-800">
                            <input type="checkbox" checked={covers.includes(d.id)} onChange={(e) => setCovers((all) => (e.target.checked ? [...all, d.id] : all.filter((x) => x !== d.id)))} />
                            {d.name}
                            {groupOf(d) && <span className="text-xs text-amber-700">· hoje com {first(groupOf(d)!)}</span>}
                          </label>
                        ))}
                      </div>
                      <p className="text-xs text-slate-500">Cada motorista fica no grupo de um folguista só; marcar aqui tira do grupo anterior.</p>
                    </fieldset>
                  )}
                  <Button type="button" variant="outline" onClick={saveGroup} disabled={busy || !dirty}>Salvar grupo</Button>
                </>
              )}
            </div>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-900">Escala do folguista em {monthLabel}</p>
              {!relief?.isRelief || dirty ? (
                <p className="text-sm text-slate-500">Salve o grupo para montar a escala do folguista.</p>
              ) : !plan ? (
                <Button type="button" onClick={preview} disabled={busy}>{busy ? 'Montando…' : 'Ver prévia'}</Button>
              ) : (
                <>
                  <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
                    {plan.days.map((d) => {
                      const wd = new Date(`${d.day}T12:00:00Z`).getUTCDay();
                      const tone = d.existing ? 'bg-slate-200 text-slate-700' : d.cover ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-50 text-slate-400';
                      return (
                        <div key={d.day} className={`rounded-md px-0.5 py-1 ${tone} ${d.uncovered.length ? 'ring-2 ring-amber-500' : ''}`} title={[d.cover ? `Cobre ${d.cover.name}${d.post?.start ? ` (${d.post.start}–${d.post.end})` : ''}` : d.existing ? 'Já escalado' : 'Folga', d.uncovered.length ? `Sem cobertura: ${d.uncovered.map((u) => u.name).join(', ')}` : ''].filter(Boolean).join(' · ')}>
                          <span className="block text-[10px] opacity-70">{WEEK[wd]} {Number(d.day.slice(8))}</span>
                          <span className="block truncate font-semibold">{d.existing ? 'escalado' : d.cover ? first(d.cover.name) : 'F'}</span>
                        </div>
                      );
                    })}
                  </div>
                  <ul className="space-y-1 text-sm text-slate-700">
                    <li><strong>{plan.summary.covered}</strong> {plan.summary.covered === 1 ? 'dia cobrindo folga' : 'dias cobrindo folgas'} · <strong>{plan.summary.off}</strong> de folga do folguista</li>
                    {plan.summary.existing > 0 && <li>{plan.summary.existing} {plan.summary.existing === 1 ? 'dia já estava' : 'dias já estavam'} na escala dele e não mudam.</li>}
                    {plan.summary.uncovered > 0 && <li className="text-amber-800">{plan.summary.uncovered} {plan.summary.uncovered === 1 ? 'folga fica' : 'folgas ficam'} sem cobertura (duas folgas no mesmo dia): marcadas em amarelo.</li>}
                    {plan.summary.noSchedule.length > 0 && <li className="text-slate-500">Sem escala no mês (não entram): {plan.summary.noSchedule.join(', ')}.</li>}
                  </ul>
                  {plan.issues.length > 0 && <IssueList issues={plan.issues} rules={plan.rules} />}
                </>
              )}
            </div>
          </div>
        )}

        {error && data && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Fechar</Button>
          {plan && !dirty && <Button type="button" onClick={apply} disabled={busy || !plan.summary.covered}>{busy ? 'Gravando…' : 'Gravar na escala'}</Button>}
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}
