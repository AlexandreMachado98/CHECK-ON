'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage, type Vehicle, type WorkFront } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { RouteRow } from '@/lib/routes';

const selectClass = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/** ISO -> valor do campo datetime-local (hora do navegador). */
function toLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Correção de um trecho pelo gestor: veículo (placa errada), frente, lugar, km e horários. Num trecho aberto (rota
 * esquecida), informar a chegada encerra. O motivo é obrigatório e fica registrado com quem corrigiu.
 */
export function LegEditDialog({ leg, onClose, onSaved }: { leg: RouteRow; onClose: () => void; onSaved: () => void }) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fronts, setFronts] = useState<WorkFront[]>([]);
  const [vehicleId, setVehicleId] = useState(leg.vehicle.id);
  const [frontId, setFrontId] = useState(leg.workFront?.id ?? '');
  const ida = leg.kind === 'IDA';
  const [place, setPlace] = useState((ida ? leg.destinationName : leg.originName) ?? '');
  const [startKm, setStartKm] = useState(String(leg.startKm));
  const [endKm, setEndKm] = useState(leg.endKm == null ? '' : String(leg.endKm));
  const [startedAt, setStartedAt] = useState(toLocal(leg.startedAt));
  const [endedAt, setEndedAt] = useState(toLocal(leg.endedAt));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Vehicle[]>('/vehicles').then((res) => setVehicles(res.data.filter((v) => v.isActive || v.id === leg.vehicle.id))).catch(() => setVehicles([]));
    api.get<WorkFront[]>('/work-fronts').then((res) => setFronts(res.data.filter((f) => f.isActive || f.id === leg.workFront?.id))).catch(() => setFronts([]));
  }, [leg.vehicle.id, leg.workFront?.id]);

  // Só as frentes do contrato do veículo escolhido (a API recusa frente de outro contrato).
  const unitId = vehicles.find((v) => v.id === vehicleId)?.fleet?.unitId;
  const shownFronts = unitId ? fronts.filter((f) => f.unitId === unitId) : fronts;

  const toInt = (v: string) => (v.trim() === '' ? null : Number(v.replace(/\D/g, '')));

  async function save() {
    const s = toInt(startKm);
    const e = toInt(endKm);
    if (s == null) return setError('Informe o km de saída.');
    if ((e == null) !== !endedAt) return setError('Para encerrar, informe o km e a hora de chegada (ou deixe os dois vazios).');
    if (note.trim().length < 5) return setError('Escreva o motivo da correção (pelo menos 5 letras).');
    setSaving(true);
    setError('');
    try {
      await api.put(`/routes/legs/${leg.id}`, {
        vehicleId,
        workFrontId: frontId || null,
        ...(ida ? { destinationName: place } : { originName: place }),
        startKm: s,
        endKm: e,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: endedAt ? new Date(endedAt).toISOString() : null,
        note: note.trim(),
      });
      notify(leg.endKm == null && e != null ? 'Rota encerrada.' : 'Trecho corrigido.', 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível corrigir o trecho.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{leg.endKm == null ? 'Corrigir ou encerrar o trecho' : 'Corrigir o trecho'}</DialogTitle>
          <DialogDescription>{leg.driver.name} · {ida ? 'ida' : 'volta'}. A correção fica registrada com o seu nome e o motivo. O km do veículo só sobe; para baixar, use “Corrigir km” no veículo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="leg-vehicle" className="text-xs">Veículo</Label>
            <select id="leg-vehicle" className={selectClass} value={vehicleId} onChange={(e) => {
              const next = vehicles.find((v) => v.id === e.target.value);
              setVehicleId(e.target.value);
              // Trocou para um veículo de outro contrato: a frente antiga não vale mais.
              if (next?.fleet?.unitId && fronts.find((f) => f.id === frontId)?.unitId !== next.fleet.unitId) setFrontId('');
            }}>
              {!vehicles.some((v) => v.id === leg.vehicle.id) && <option value={leg.vehicle.id}>{leg.vehicle.plate}</option>}
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.plate}{v.prefix ? ` · ${v.prefix}` : ''}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leg-front" className="text-xs">Frente de trabalho</Label>
            <select id="leg-front" className={selectClass} value={frontId} onChange={(e) => setFrontId(e.target.value)}>
              <option value="">Sem frente</option>
              {shownFronts.map((f) => <option key={f.id} value={f.id}>{f.name}{f.unit ? ` · ${f.unit.name}` : ''}</option>)}
            </select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="leg-place" className="text-xs">{ida ? 'Destino' : 'Ponto de partida'}</Label>
            <Input id="leg-place" maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leg-start-km" className="text-xs">Km de saída</Label>
            <Input id="leg-start-km" inputMode="numeric" value={startKm} onChange={(e) => setStartKm(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leg-end-km" className="text-xs">Km de chegada</Label>
            <Input id="leg-end-km" inputMode="numeric" value={endKm} onChange={(e) => setEndKm(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leg-start-at" className="text-xs">Saída</Label>
            <Input id="leg-start-at" type="datetime-local" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leg-end-at" className="text-xs">Chegada</Label>
            <Input id="leg-end-at" type="datetime-local" value={endedAt} onChange={(e) => setEndedAt(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="leg-note" className="text-xs">Motivo da correção</Label>
            <Input id="leg-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving ? 'Salvando…' : leg.endKm == null && endKm.trim() ? 'Encerrar a rota' : 'Salvar correção'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
