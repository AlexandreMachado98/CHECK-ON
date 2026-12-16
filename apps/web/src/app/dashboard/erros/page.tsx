'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bug, CheckCircle2, RotateCcw } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ErrorState } from '@/components/page-states';

type ErrorItem = {
  id: string;
  source: 'API' | 'PORTAL' | 'APP';
  message: string;
  detail: string | null;
  path: string | null;
  method: string | null;
  status: number | null;
  appVersion: string | null;
  tenantName: string | null;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
};
type ErrorList = { open: number; last24h: number; items: ErrorItem[] };
type Status = 'OPEN' | 'RESOLVED' | 'ALL';

const SOURCE: Record<ErrorItem['source'], { label: string; className: string }> = {
  API: { label: 'Servidor', className: 'bg-rose-100 text-rose-800' },
  PORTAL: { label: 'Portal', className: 'bg-sky-100 text-sky-800' },
  APP: { label: 'App', className: 'bg-amber-100 text-amber-800' },
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * Erros do sistema (só o administrador da plataforma): os erros inesperados do servidor, as telas do portal que
 * quebraram e os fechamentos do app, agrupados (o mesmo erro soma vezes), sem dados pessoais.
 */
export default function SystemErrorsPage() {
  const [status, setStatus] = useState<Status>('OPEN');
  const [data, setData] = useState<ErrorList | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    return api
      .get<ErrorList>('/errors', { params: { status } })
      .then((res) => {
        setData(res.data);
        setError('');
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar os erros.')));
  }, [status]);

  useEffect(() => { void load(); }, [load]);

  async function toggle(item: ErrorItem) {
    setBusy(item.id);
    try {
      await api.patch(`/errors/${item.id}`, { resolved: !item.resolvedAt });
      notify(item.resolvedAt ? 'Erro reaberto.' : 'Marcado como resolvido. Se voltar a acontecer, ele reabre sozinho.', 'success');
      await load();
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível atualizar o erro.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><Bug className="h-6 w-6" aria-hidden="true" />Erros do sistema</h1>
        <p className="text-sm text-slate-500">Erros inesperados do servidor, telas do portal que quebraram e o app fechando sozinho. O mesmo erro soma as vezes. Sem dados pessoais: e-mails, CPFs e ids são apagados antes de guardar.</p>
      </div>

      {data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Erros em aberto</p><p className={`text-2xl font-bold ${data.open ? 'text-rose-700' : 'text-emerald-700'}`}>{data.open}</p></CardContent></Card>
          <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Aconteceram nas últimas 24 h</p><p className={`text-2xl font-bold ${data.last24h ? 'text-amber-700' : 'text-emerald-700'}`}>{data.last24h}</p></CardContent></Card>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(['OPEN', 'RESOLVED', 'ALL'] as const).map((s) => (
          <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} onClick={() => setStatus(s)}>
            {s === 'OPEN' ? 'Em aberto' : s === 'RESOLVED' ? 'Resolvidos' : 'Todos'}
          </Button>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {data && data.items.length === 0 && (
        <Card><CardContent className="flex items-center gap-2 p-6 text-sm text-emerald-700"><CheckCircle2 className="h-5 w-5" aria-hidden="true" />{status === 'OPEN' ? 'Nenhum erro em aberto.' : 'Nada por aqui.'}</CardContent></Card>
      )}

      <div className="space-y-2">
        {data?.items.map((e) => (
          <Card key={e.id} className={e.resolvedAt ? 'opacity-70' : ''}>
            <CardContent className="space-y-2 p-4">
              <div className="flex flex-wrap items-start gap-2">
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${SOURCE[e.source].className}`}>{SOURCE[e.source].label}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{e.count}×</span>
                <p className="min-w-0 flex-1 break-words text-sm font-medium text-slate-900">{e.message}</p>
                <Button size="sm" variant="outline" onClick={() => void toggle(e)} disabled={busy === e.id}>
                  {e.resolvedAt ? <><RotateCcw className="mr-1 h-4 w-4" aria-hidden="true" />Reabrir</> : <><CheckCircle2 className="mr-1 h-4 w-4" aria-hidden="true" />Resolvido</>}
                </Button>
              </div>
              <p className="text-xs text-slate-500">
                {[e.method && e.path ? `${e.method} ${e.path}` : e.path, e.status ? `status ${e.status}` : null, e.appVersion ? `versão ${e.appVersion}` : null, e.tenantName, `primeira vez ${when(e.firstSeenAt)}`, `última ${when(e.lastSeenAt)}`, e.resolvedAt ? `resolvido ${when(e.resolvedAt)}` : null].filter(Boolean).join(' · ')}
              </p>
              {e.detail && (
                <>
                  <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={() => setOpenId(openId === e.id ? null : e.id)}>
                    {openId === e.id ? 'Esconder detalhe técnico' : 'Ver detalhe técnico'}
                  </button>
                  {openId === e.id && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-slate-900 p-3 text-[11px] text-slate-100">{e.detail}</pre>}
                </>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
