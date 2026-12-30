'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { formatKm } from '@/lib/utils';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Preview = { removed: number; legs: { kind: string; label: string; startKm: number; endKm: number | null; startedAt: string; endedAt: string | null; kmDriven: number | null }[] };
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Unificar viagens duplicadas: mostra como a viagem fica (prévia do servidor, sem gravar) e só grava ao confirmar.
 */
export function MergeTripsDialog({ tripIds, onClose, onDone }: { tripIds: string[]; onClose: () => void; onDone: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api.post<Preview>('/routes/trips/merge', { tripIds, dryRun: true })
      .then((res) => alive && setPreview(res.data))
      .catch((err) => alive && setError(apiErrorMessage(err, 'Não foi possível montar a prévia.')));
    return () => { alive = false; };
  }, [tripIds]);

  async function confirm() {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post<Preview>('/routes/trips/merge', { tripIds });
      notify(`Viagens unificadas. ${data.removed} ${data.removed === 1 ? 'trecho duplicado removido' : 'trechos duplicados removidos'}.`, 'success');
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível unificar.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Unificar {tripIds.length} viagens</DialogTitle>
          <DialogDescription>O sistema junta os dados numa viagem só: a saída mais cedo, a chegada informada e os lugares. Os trechos duplicados saem. A correção fica registrada com o seu nome.</DialogDescription>
        </DialogHeader>
        {!preview && !error && <p className="py-6 text-center text-sm text-slate-500">Montando a prévia…</p>}
        {preview && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-900">Como a viagem fica</p>
            {preview.legs.map((l) => (
              <div key={l.kind} className="rounded-lg border border-slate-200 p-3 text-sm">
                <p className="font-semibold text-slate-900">{l.kind === 'IDA' ? 'Ida' : 'Volta'} · {l.label}</p>
                <p className="tabular-nums text-slate-600">Saída {hhmm(l.startedAt)} com {formatKm(l.startKm)} → {l.endKm == null ? 'ainda aberta' : `chegada ${hhmm(l.endedAt)} com ${formatKm(l.endKm)}`}{l.kmDriven != null ? ` · ${formatKm(l.kmDriven)} rodados` : ''}</p>
              </div>
            ))}
            <p className="text-sm text-slate-600">{preview.removed} {preview.removed === 1 ? 'trecho duplicado vai sair' : 'trechos duplicados vão sair'}.</p>
          </div>
        )}
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={confirm} disabled={saving || !preview}>{saving ? 'Unificando…' : 'Unificar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
