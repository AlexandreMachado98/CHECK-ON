'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage, type Vehicle } from '@/lib/types';
import { formatKm } from '@/lib/utils';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * Corrigir o km do veículo: o único jeito de baixar um km digitado errado (inspeção, rota e abastecimento só sobem).
 * O motivo é obrigatório; fica registrado quem corrigiu, quando e o km anterior.
 */
export function MileageDialog({ vehicle, onClose, onSaved }: { vehicle: Vehicle; onClose: () => void; onSaved: () => void }) {
  const [km, setKm] = useState(String(vehicle.mileage ?? 0));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    const value = Number(km.replace(/\D/g, ''));
    if (!km.trim() || !Number.isFinite(value)) return setError('Informe o km do painel.');
    if (note.trim().length < 5) return setError('Escreva o motivo da correção (pelo menos 5 letras).');
    setSaving(true);
    setError('');
    try {
      await api.put(`/vehicles/${vehicle.id}/mileage`, { km: value, note: note.trim() });
      notify(`Km do ${vehicle.plate} corrigido para ${formatKm(value)}.`, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível corrigir o km.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Corrigir o km do {vehicle.plate}</DialogTitle>
          <DialogDescription>Hoje: {formatKm(vehicle.mileage ?? 0)}. Use quando um km foi digitado errado (por exemplo, com um zero a mais). Os próximos registros passam a comparar com o km corrigido.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="mileage-km" className="text-xs">Km certo do painel</Label>
            <Input id="mileage-km" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mileage-note" className="text-xs">Motivo</Label>
            <Input id="mileage-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : 'Corrigir km'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
