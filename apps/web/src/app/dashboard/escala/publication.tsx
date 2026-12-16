'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Smartphone } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { confirmAction, notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';

type Publication = { month: string; enabled: boolean; published: boolean; publishedAt: string | null; publishedByName: string | null };

/**
 * A escala do mês no app dos colaboradores: só aparece depois de lançada aqui (e com a função Escala ligada nas
 * configurações). Antes disso, o app não mostra turno, folga nem "fui chamado para trabalhar".
 */
export function PublicationBar({ month, monthLabel }: { month: string; monthLabel: string }) {
  const [pub, setPub] = useState<Publication | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    return api
      .get<Publication>('/assignments/publication', { params: { month } })
      .then((res) => setPub(res.data))
      .catch(() => setPub(null));
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  async function toggle(published: boolean) {
    if (!published && !(await confirmAction({ title: 'Tirar a escala do app', message: `Os colaboradores deixam de ver a escala de ${monthLabel} no app (turno do dia e folga). Ela continua aqui no portal.`, confirmLabel: 'Tirar do app', danger: true }))) return;
    setBusy(true);
    try {
      setPub((await api.put<Publication>('/assignments/publication', { month, published })).data);
      notify(published ? `Escala de ${monthLabel} lançada: os colaboradores já veem turno e folga no app.` : `Escala de ${monthLabel} tirada do app.`, 'success');
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível mudar a escala no app.'));
    } finally {
      setBusy(false);
    }
  }

  if (!pub) return null;
  const when = pub.publishedAt ? new Date(pub.publishedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm ${!pub.enabled ? 'border-slate-200 bg-slate-50 text-slate-700' : pub.published ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
      <Smartphone className="h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {!pub.enabled ? (
          <>A função Escala está <strong>desligada</strong>: o app dos colaboradores não mostra nada de escala. <Link href="/dashboard/settings" className="font-semibold underline">Ligar nas configurações</Link></>
        ) : pub.published ? (
          <>Escala de {monthLabel} <strong>lançada no app</strong>{when ? ` em ${when}` : ''}{pub.publishedByName ? ` por ${pub.publishedByName}` : ''}: os colaboradores veem turno e folga.</>
        ) : (
          <>Escala de {monthLabel} <strong>ainda não lançada no app</strong>: os colaboradores não veem nada de escala até você lançar.</>
        )}
      </p>
      {pub.enabled && (pub.published
        ? <Button size="sm" variant="outline" onClick={() => void toggle(false)} disabled={busy}>Tirar do app</Button>
        : <Button size="sm" onClick={() => void toggle(true)} disabled={busy}>{busy ? 'Lançando…' : 'Lançar no app'}</Button>)}
    </div>
  );
}
