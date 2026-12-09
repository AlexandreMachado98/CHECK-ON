'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', weekday: 'short', timeZone: 'UTC' });

/**
 * Frente de trabalho dos colaboradores de uma rota da grade (clique na coluna ROTA). Muda a frente nos dias de escala
 * do mês, a partir do dia escolhido; o veículo de outro contrato sai daqueles dias.
 */
export function FrontDialog({
  edit,
  fronts,
  units,
  days,
  month,
  onClose,
  onSaved,
}: {
  edit: { drivers: { id: string; name: string; scheduled: boolean }[]; route: string };
  fronts: { id: string; name: string; unitId: string }[];
  units: { id: string; name: string }[];
  days: string[];
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [frontId, setFrontId] = useState(fronts.find((f) => f.name === edit.route)?.id ?? '');
  const [from, setFrom] = useState(days[0]);
  const [picked, setPicked] = useState<string[]>(edit.drivers.filter((d) => d.scheduled).map((d) => d.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const byUnit = [...new Set(fronts.map((f) => f.unitId))].map((u) => ({ unit: unitName.get(u) ?? 'Sem contrato', items: fronts.filter((f) => f.unitId === u) }));

  async function save() {
    if (!frontId) return setError('Escolha a frente de trabalho.');
    if (!picked.length) return setError('Escolha pelo menos um colaborador.');
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/assignments/front', { driverIds: picked, month, workFrontId: frontId, from });
      if (!data.days) notify('Nenhum dia de escala nesse período. Monte a escala primeiro e depois escolha a frente.', 'info');
      else notify(`${data.front}: ${data.days} ${data.days === 1 ? 'dia atualizado' : 'dias atualizados'}.${data.vehiclesCleared ? ` O veículo saiu de ${data.vehiclesCleared} ${data.vehiclesCleared === 1 ? 'dia' : 'dias'} por ser de outro contrato.` : ''}`, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível mudar a frente de trabalho.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Frente de trabalho</DialogTitle>
          <DialogDescription>Muda a rota dos colaboradores nos dias de escala do mês. Horários e folgas continuam iguais.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="front-id" className="text-xs">Frente</Label>
            <select id="front-id" className={selectClass} value={frontId} onChange={(e) => setFrontId(e.target.value)}>
              <option value="">Escolha…</option>
              {byUnit.map((g) => (
                <optgroup key={g.unit} label={g.unit}>
                  {g.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="front-from" className="text-xs">A partir de</Label>
            <select id="front-from" className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)}>
              {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
          </div>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-slate-700">Colaboradores</legend>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2">
            {edit.drivers.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm text-slate-800">
                <input type="checkbox" checked={picked.includes(d.id)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, d.id] : all.filter((x) => x !== d.id)))} />
                {d.name}{!d.scheduled && <span className="text-xs text-slate-500">· sem escala no mês</span>}
              </label>
            ))}
          </div>
        </fieldset>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Salvar frente'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
