'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { confirmAction, notify } from '@/components/feedback';

/** Seleção de itens da lista para excluir vários de uma vez (dados de teste, por exemplo). */
export function useBulkSelection() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return { selected, setSelected, toggle, clear: () => setSelected(new Set()) };
}

/** Caixa de seleção de um item da lista. */
export function SelectBox({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-rose-700" checked={checked} onChange={onChange} aria-label={label} />;
}

/**
 * Barra de exclusão em lote: marcar todos os da lista, limpar e excluir os marcados (com confirmação).
 * [endpoint]: POST com { ids } que devolve { removed }.
 */
export function BulkDeleteBar({
  visibleIds,
  selected,
  setSelected,
  endpoint,
  noun,
  warning,
  onDone,
}: {
  visibleIds: string[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  endpoint: string;
  noun: { one: string; many: string };
  warning: string;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const count = selected.size;
  const allMarked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  async function removeSelected() {
    const ids = [...selected];
    const ok = await confirmAction({
      title: `Excluir ${ids.length} ${ids.length === 1 ? noun.one : noun.many}?`,
      message: `${warning} Não tem como desfazer.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api.post<{ removed: number }>(endpoint, { ids });
      notify(`${res.data.removed} ${res.data.removed === 1 ? noun.one : noun.many} excluída${res.data.removed === 1 ? '' : 's'}.`, 'success');
      setSelected(new Set());
      onDone();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível excluir.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-4 py-2 text-sm">
      <label className="flex cursor-pointer items-center gap-2 text-slate-700">
        <input
          type="checkbox"
          className="h-4 w-4 accent-rose-700"
          checked={allMarked}
          onChange={() => setSelected(allMarked ? new Set() : new Set(visibleIds))}
        />
        Marcar todas desta lista
      </label>
      {count > 0 && <span className="text-slate-600">{count} marcada{count === 1 ? '' : 's'}</span>}
      <Button
        size="sm"
        variant="outline"
        className="ml-auto border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
        disabled={!count || busy}
        onClick={() => void removeSelected()}
      >
        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
        {busy ? 'Excluindo…' : 'Excluir marcadas'}
      </Button>
    </div>
  );
}
