'use client';

import { FileDown, FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { todayLocal } from '@/lib/esg';
import { nOf } from '@/lib/utils';

/** Barra para gerar relatórios: data de envio (editável) e botões, com estado de "Gerando…". */
export function ReportBar({ sentAt, onSentAt, busy, disabled, actions }: {
  sentAt: string;
  onSentAt: (v: string) => void;
  busy: string;
  disabled?: boolean;
  actions: { key: string; label: string; icon: 'pdf' | 'xlsx' | 'csv'; primary?: boolean; run: () => void }[];
}) {
  return (
    <div className="rounded-lg border bg-slate-50 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="report-sent-at" className="mb-1 block text-xs font-medium text-slate-700">Data de envio</label>
          <Input id="report-sent-at" type="date" className="h-9 w-40 bg-white" value={sentAt} max="2100-12-31" onChange={(e) => onSentAt(e.target.value || todayLocal())} aria-label="Data de envio do relatório" />
        </div>
        {actions.map((a) => (
          <Button key={a.key} variant={a.primary ? 'default' : 'outline'} disabled={disabled || !!busy} onClick={a.run}>
            {a.icon === 'xlsx' ? <FileSpreadsheet className="mr-1 h-4 w-4" /> : <FileDown className="mr-1 h-4 w-4" />}{busy === a.key ? 'Gerando…' : a.label}
          </Button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">A data de envio sai no relatório. A data e a hora reais em que o sistema gerou o arquivo também aparecem, para a auditoria.</p>
    </div>
  );
}

/** Lista do que está pronto e do que falta antes de enviar o relatório. */
export function ReadinessList({ items }: { items: { ok: boolean; text: string; hint?: string }[] }) {
  const pending = items.filter((i) => !i.ok).length;
  return (
    <div className="space-y-1">
      <p className={`text-sm font-medium ${pending ? 'text-amber-800' : 'text-emerald-800'}`}>{pending ? `${nOf(pending, 'pendência', 'pendências')} antes de enviar` : 'Tudo pronto para enviar'}</p>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.text} className="flex items-start gap-1.5">
            <span aria-hidden className={i.ok ? 'text-emerald-700' : 'text-amber-700'}>{i.ok ? '✓' : '!'}</span>
            <span className={i.ok ? 'text-slate-700' : 'text-amber-900'}>{i.text}{!i.ok && i.hint ? <span className="block text-xs text-slate-500">{i.hint}</span> : null}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
