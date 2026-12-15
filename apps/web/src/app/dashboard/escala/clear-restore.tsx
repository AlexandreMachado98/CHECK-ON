'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { selectClass } from './extra-shifts';

interface Front { id: string; name: string; unitId: string }
type Snapshot = { id: string; reason: 'LIMPAR' | 'GERAR' | 'RESTAURAR'; label: string; rowCount: number; createdByName: string | null; createdAt: string; restoredAt: string | null };

const REASON: Record<Snapshot['reason'], string> = { LIMPAR: 'Limpeza', GERAR: 'Escala automática', RESTAURAR: 'Restauração' };
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Limpa a escala do mês a partir de um dia (toda ou de uma frente). Antes, o sistema guarda uma cópia. */
export function ClearDialog({ month, monthLabel, fronts, onClose, onSaved }: { month: string; monthLabel: string; fronts: Front[]; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState('');
  const [frontId, setFrontId] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      const r = (await api.post<{ removed: number }>('/assignments/clear', { month, ...(from ? { from } : {}), ...(frontId ? { workFrontId: frontId } : {}) })).data;
      notify(r.removed ? `${r.removed} ${r.removed === 1 ? 'dia apagado' : 'dias apagados'}. Use "Restaurar escala" para voltar.` : 'Nada para limpar nesse período.', r.removed ? 'success' : 'info');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível limpar a escala.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Limpar escala de {monthLabel}</DialogTitle>
          <DialogDescription>Apaga os dias de trabalho do período. Antes, o sistema guarda uma cópia: dá para voltar em &quot;Restaurar escala&quot;.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="clear-from" className="text-xs">A partir do dia (opcional)</Label>
            <Input id="clear-from" type="date" value={from} min={`${month}-01`} max={`${month}-31`} onChange={(e) => setFrom(e.target.value)} />
            <p className="text-xs text-slate-500">Vazio: de hoje até o fim do mês (ou o mês todo, se ainda não começou). Dias que já passaram não são apagados.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="clear-front" className="text-xs">O que limpar</Label>
            <select id="clear-front" className={selectClass} value={frontId} onChange={(e) => setFrontId(e.target.value)}>
              <option value="">Toda a escala</option>
              {fronts.map((f) => <option key={f.id} value={f.id}>Só a frente {f.name}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-1" />
            <span>Entendi: os dias somem da escala (e do app) até eu gerar de novo ou restaurar.</span>
          </label>
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button type="button" variant="destructive" onClick={() => void run()} disabled={busy || !sure}>{busy ? 'Limpando…' : 'Limpar escala'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Volta a escala como estava antes de uma limpeza, de uma escala automática ou de outra restauração. */
export function RestoreDialog({ month, monthLabel, onClose, onSaved }: { month: string; monthLabel: string; onClose: () => void; onSaved: () => void }) {
  const [list, setList] = useState<Snapshot[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Snapshot[]>('/assignments/snapshots', { params: { month } })
      .then((r) => setList(r.data))
      .catch((err) => { setError(apiErrorMessage(err, 'Não foi possível buscar as cópias da escala.')); setList([]); });
  }, [month]);

  async function restore(s: Snapshot) {
    setBusy(s.id);
    setError('');
    try {
      const r = (await api.post<{ restored: number; skipped: number }>(`/assignments/snapshots/${s.id}/restore`)).data;
      notify(`Escala restaurada: ${r.restored} ${r.restored === 1 ? 'dia' : 'dias'} de volta${r.skipped ? ` (${r.skipped} de colaboradores inativos ficaram de fora)` : ''}. A escala de antes da restauração também foi guardada.`, 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível restaurar a escala.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Restaurar escala de {monthLabel}</DialogTitle>
          <DialogDescription>Cada limpeza, escala automática ou restauração guarda como a escala estava antes. Escolha a cópia para voltar (a escala atual também é guardada antes, para poder desfazer).</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] divide-y overflow-y-auto rounded-lg border">
          {list === null && <p className="p-3 text-sm text-slate-500">Buscando…</p>}
          {list?.length === 0 && !error && <p className="p-3 text-sm text-slate-500">Nenhuma cópia guardada neste mês ainda.</p>}
          {list?.map((s) => (
            <div key={s.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-800">{s.label}</p>
                <p className="text-xs text-slate-500">{[REASON[s.reason], when(s.createdAt), s.createdByName, `${s.rowCount} ${s.rowCount === 1 ? 'dia' : 'dias'}`, s.restoredAt ? `restaurada em ${when(s.restoredAt)}` : null].filter(Boolean).join(' · ')}</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => void restore(s)} disabled={busy !== null}>{busy === s.id ? 'Restaurando…' : 'Restaurar'}</Button>
            </div>
          ))}
        </div>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy !== null}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
