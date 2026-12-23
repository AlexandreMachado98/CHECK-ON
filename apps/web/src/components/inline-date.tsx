'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';

/** Data que pode ser corrigida na própria lista: mostra a data; o lápis abre o campo e salva ao escolher. */
export function InlineDate({ value, onSave, label }: { value: string; onSave: (iso: string) => Promise<void>; label: string }) {
  const iso = value.slice(0, 10);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!editing) {
    return (
      <button type="button" className="inline-flex items-center gap-0.5 underline decoration-dotted underline-offset-2" title={`Alterar a data de ${label}`} aria-label={`Alterar a data de ${label}`} onClick={() => setEditing(true)}>
        {iso.split('-').reverse().join('/')}<Pencil className="h-3 w-3" aria-hidden />
      </button>
    );
  }
  return (
    <input type="date" autoFocus disabled={busy} defaultValue={iso} max="2100-12-31" aria-label={`Nova data de ${label}`}
      className="h-7 rounded border border-slate-300 bg-white px-1 text-xs"
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
      onChange={async (e) => {
        const v = e.target.value;
        if (!v || v === iso) return;
        setBusy(true);
        try { await onSave(v); setEditing(false); } finally { setBusy(false); }
      }} />
  );
}
