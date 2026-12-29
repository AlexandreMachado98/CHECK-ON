'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';

type Item = { key: string; at: string; tone: 'bad' | 'warn' | 'info'; title: string; sub: string; href: string };

const KIND_TEXT: Record<string, (accepted: boolean) => string> = {
  KM_INSPECAO: () => 'corrigiu o km da inspeção',
  ROTA_EDITADA: () => 'corrigiu a rota',
  ROTA_DESCARTADA: () => 'descartou uma rota',
  ROTA: (ok) => (ok ? 'rota gravada com aviso' : 'rota recusada'),
  CHECKLIST: (ok) => (ok ? 'checklist gravado com aviso' : 'checklist recusado'),
};
const DOT = { bad: 'bg-rose-500', warn: 'bg-amber-500', info: 'bg-brand-500' };
const SEEN_KEY = 'notificacoes.vistas';
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * Central de notificações do portal (sino no topo): alterações feitas pelos motoristas no app, envios recusados,
 * rotas esquecidas e avisos de trabalho fora da escala. O número mostra o que chegou desde a última vez que o sino
 * foi aberto (neste navegador). Atualiza a cada 2 minutos.
 */
export function NotificationCenter() {
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => {
    try { return localStorage.getItem(SEEN_KEY) ?? ''; } catch { return ''; }
  });
  // Ao abrir, o que chegou desde a última vez continua destacado na lista (o número do sino zera).
  const [since, setSince] = useState('');
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    Promise.allSettled([
      api.get<{ submissionIssues?: { id: string; kind: string; userName: string | null; vehicleLabel: string | null; reason: string; accepted: boolean; createdAt: string }[]; forgottenRoutes?: { id: string; startedAt: string; driver: string; plate: string; place: string }[] }>('/dashboard/today'),
      api.get<{ id: string; createdAt: string; driver: { name: string }; reasonLabel: string; authorizerName: string }[]>('/assignments/extra-shifts'),
      api.get<{ id: string; createdAt: string; driverName: string }[]>('/breath-tests/pending'),
    ]).then(([today, extra, breath]) => {
      const list: Item[] = [];
      if (today.status === 'fulfilled') {
        for (const i of today.value.data.submissionIssues ?? []) {
          const route = i.kind.startsWith('ROTA');
          list.push({ key: `s${i.id}`, at: i.createdAt, tone: i.accepted ? 'warn' : 'bad', title: `${i.userName ?? 'Motorista'}: ${(KIND_TEXT[i.kind] ?? (() => 'alteração'))(i.accepted)}${i.vehicleLabel ? ` · ${i.vehicleLabel}` : ''}`, sub: i.reason, href: route ? '/dashboard/routes' : '/dashboard/executions' });
        }
        for (const r of today.value.data.forgottenRoutes ?? []) {
          list.push({ key: `r${r.id}`, at: r.startedAt, tone: 'warn', title: `${r.driver}: rota aberta desde ${when(r.startedAt)}`, sub: `${r.plate} · ${r.place}`, href: '/dashboard/routes' });
        }
      }
      if (extra.status === 'fulfilled') {
        for (const e of extra.value.data) {
          list.push({ key: `x${e.id}`, at: e.createdAt, tone: 'info', title: `${e.driver.name}: trabalho fora da escala`, sub: `${e.reasonLabel} · liberado por ${e.authorizerName}`, href: '/dashboard/escala' });
        }
      }
      if (breath.status === 'fulfilled') {
        for (const b of breath.value.data) {
          list.push({ key: `b${b.id}`, at: b.createdAt, tone: 'bad', title: `${b.driverName}: bafômetro`, sub: 'Espera a decisão do gestor', href: '/dashboard/bafometro' });
        }
      }
      setItems(list.sort((a, b) => b.at.localeCompare(a.at)));
    });
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), 120_000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);

  const unread = items.filter((i) => i.at > seen).length;
  function toggle() {
    if (!open) {
      const now = new Date().toISOString();
      try { localStorage.setItem(SEEN_KEY, now); } catch {}
      setSince(seen);
      setSeen(now);
    }
    setOpen((o) => !o);
  }

  return (
    <div className="relative" ref={box}>
      <Button variant="ghost" size="icon" className="relative text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={unread ? `Notificações: ${unread} novas` : 'Notificações'} aria-expanded={open} onClick={toggle}>
        <Bell className="h-4 w-4" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[11px] font-bold leading-[18px] text-[#ffffff]">{unread > 99 ? '99+' : unread}</span>}
      </Button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg" role="dialog" aria-label="Notificações">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Notificações</p>
            <span className="text-xs text-slate-500">últimos 7 dias</span>
          </div>
          {!items.length ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">Nada por aqui. As alterações dos motoristas e os avisos aparecem neste sino.</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
              {items.map((i) => (
                <li key={i.key}>
                  <Link href={i.href} onClick={() => setOpen(false)} className={`flex gap-3 px-4 py-3 hover:bg-slate-50 ${i.at > since ? 'bg-brand-50/60' : ''}`}>
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[i.tone]}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{i.title}</span>
                      <span className="block text-xs text-slate-600">{i.sub}</span>
                      <span className="block text-[11px] text-slate-400">{when(i.at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
