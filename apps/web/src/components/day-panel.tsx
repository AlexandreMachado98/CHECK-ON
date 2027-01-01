'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { formatCount } from '@/lib/utils';
import type { NC } from '@/lib/types';

interface Today {
  day: string;
  updatedAt: string;
  hour: number;
  checklists: { done: number; expected: number; yesterday: number };
  inRoute: { now: number; yesterday: number };
  notStarted: { count: number; late: number; usesSchedule: boolean };
  submissionIssues?: { id: string; kind: string; userName: string | null; vehicleLabel: string | null; reason: string; accepted: boolean; createdAt: string }[];
  forgottenRoutes?: { id: string; startedAt: string; driver: string; plate: string; place: string }[];
  fleet: { total: number; released: number; attention: number; blocked: number; list: { id: string; plate: string; status: string; reason: string }[] };
  departures: number[];
  /** absences: ausências marcadas hoje (férias, atestado...), com a sigla e o nome da legenda. */
  schedule: { scheduled: number; started: number; fronts: { name: string; scheduled: number; started: number }[]; absences?: { driverId: string; name: string; code: string; label: string | null; until?: string }[] } | null;
}
interface Pending { key: string; tone: 'warn' | 'bad' | 'info'; title: string; sub: string; action: string; href: string }

const DOT = { warn: 'bg-amber-500', bad: 'bg-rose-500', info: 'bg-sky-500' };
const NC_TEXT = (nc: NC) => nc.answer?.item?.text ?? nc.item?.text ?? (nc.report ? `Avaria relatada: ${nc.report.category}` : 'Não conformidade');

function delta(now: number, before: number, unit = '') {
  const d = now - before;
  if (d === 0) return { text: 'igual a ontem neste horário', tone: 'text-slate-500' };
  return { text: `${d > 0 ? '+' : '−'}${formatCount(Math.abs(d))}${unit} que ontem neste horário`, tone: d > 0 ? 'text-emerald-700' : 'text-amber-700' };
}

/**
 * Painel do dia (opção B): números grandes comparados com ontem no mesmo horário, saídas por hora, o que precisa
 * de ação (com o botão de cada uma), a cobertura da escala por frente e os veículos que pedem atenção.
 */
export function DayPanel() {
  const [today, setToday] = useState<Today | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const today = api.get<Today>('/dashboard/today');
      today.then((res) => alive && (setToday(res.data), setFailed(false))).catch(() => alive && setFailed(true));
      Promise.allSettled([
        today,
        api.get<{ id: string; driver: { name: string }; reasonLabel: string; authorizerName: string }[]>('/assignments/extra-shifts'),
        api.get<{ items: NC[]; total: number }>('/ncs', { params: { page: 1, pageSize: 4, status: 'ACTIVE', sort: 'severity' } }),
        api.get<{ items: { kind: string; label: string; subject: { name: string }; daysLeft: number }[] }>('/expirations', { params: { days: 7 } }),
        api.get<{ received: number }>('/suggestions/summary'),
        // Checklists concluídos que ainda não têm a assinatura de conferência do Supervisor ou do TST.
        api.get<{ total: number }>('/checklists', { params: { page: 1, pageSize: 1, signature: 'PENDING' } }),
      ]).then(([day, extra, ncs, exp, sug, toSign]) => {
        if (!alive) return;
        const list: Pending[] = [];
        if (toSign.status === 'fulfilled' && toSign.value.data.total > 0) {
          const n = toSign.value.data.total;
          list.push({ key: 'sign', tone: 'warn', title: `${formatCount(n)} ${n === 1 ? 'checklist aguardando' : 'checklists aguardando'} assinatura`, sub: 'Conferência do responsável', action: 'Assinar', href: '/dashboard/executions?assinatura=pendente' });
        }
        // Rota esquecida: trecho aberto há mais de 16 h. O gestor encerra ou corrige no relatório de rotas.
        if (day.status === 'fulfilled') {
          for (const r of day.value.data.forgottenRoutes ?? []) {
            const since = new Date(r.startedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            list.push({ key: `r${r.id}`, tone: 'warn', title: `${r.driver}: rota aberta desde ${since}`, sub: `${r.plate} · ${r.place} · rota esquecida`, action: 'Encerrar', href: '/dashboard/routes' });
          }
          // Envio do app recusado (não entrou no sistema) ou aceito com aviso.
          for (const i of day.value.data.submissionIssues ?? []) {
            // Alteração feita pelo motorista no app (km da inspeção, rota corrigida ou descartada) ou envio com problema.
            const what: Record<string, string> = {
              KM_INSPECAO: 'corrigiu o km da inspeção',
              ROTA_EDITADA: 'corrigiu a rota',
              ROTA_DESCARTADA: 'descartou uma rota',
              ROTA: i.accepted ? 'rota gravada com aviso' : 'rota recusada',
              CHECKLIST: i.accepted ? 'checklist gravado com aviso' : 'checklist recusado',
            };
            const route = i.kind.startsWith('ROTA');
            list.push({
              key: `s${i.id}`,
              tone: i.accepted ? 'warn' : 'bad',
              title: `${i.userName ?? 'Motorista'}: ${what[i.kind] ?? 'alteração'}${i.vehicleLabel ? ` · ${i.vehicleLabel}` : ''}`,
              sub: i.reason,
              action: 'Ver',
              href: route ? '/dashboard/routes' : '/dashboard/executions',
            });
          }
        }
        if (extra.status === 'fulfilled') for (const e of extra.value.data) list.push({ key: `x${e.id}`, tone: 'warn', title: `${e.driver.name} fora da escala`, sub: `${e.reasonLabel} · liberado por ${e.authorizerName}`, action: 'Confirmar', href: '/dashboard/escala' });
        if (ncs.status === 'fulfilled') for (const nc of ncs.value.data.items) list.push({ key: `n${nc.id}`, tone: nc.severity === 'CRITICAL' || nc.severity === 'HIGH' ? 'bad' : 'warn', title: `${nc.vehicle?.plate ?? 'Veículo'}: ${NC_TEXT(nc)}`, sub: nc.severity === 'CRITICAL' ? 'NC crítica · veículo bloqueado' : 'NC aberta', action: 'Tratar', href: '/dashboard/ncs' });
        if (exp.status === 'fulfilled') for (const it of exp.value.data.items.slice(0, 3)) list.push({ key: `v${it.kind}${it.label}${it.subject.name}`, tone: it.daysLeft < 0 ? 'bad' : 'warn', title: `${it.label} · ${it.subject.name}`, sub: it.daysLeft < 0 ? `venceu há ${-it.daysLeft} dias` : it.daysLeft === 0 ? 'vence hoje' : `vence em ${it.daysLeft} dias`, action: 'Ver', href: '/dashboard/vencimentos' });
        if (sug.status === 'fulfilled' && sug.value.data.received > 0) list.push({ key: 'sug', tone: 'info', title: `${sug.value.data.received} ${sug.value.data.received === 1 ? 'sugestão nova' : 'sugestões novas'} de passageiros`, sub: 'Sugestões de melhoria', action: 'Responder', href: '/dashboard/suggestions' });
        setPending(list);
        // O total conta todas as NCs abertas, não só as quatro da lista.
        setPendingTotal(list.length + (ncs.status === 'fulfilled' ? Math.max(0, ncs.value.data.total - ncs.value.data.items.length) : 0) + (exp.status === 'fulfilled' ? Math.max(0, exp.value.data.items.length - 3) : 0));
      });
    };
    load();
    // Atualiza a cada 2 minutos com a aba visível.
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), 120_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const card = 'min-w-0 rounded-xl border border-slate-200 bg-white p-5';
  if (failed && !today) return <p className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Não foi possível carregar o painel do dia.</p>;
  if (!today) return <div className="mb-6 h-64 animate-pulse rounded-xl bg-slate-200/60" aria-label="Carregando o painel do dia" />;

  const ck = delta(today.checklists.done, today.checklists.yesterday);
  const rt = delta(today.inRoute.now, today.inRoute.yesterday);
  const maxBar = Math.max(1, ...today.departures);
  const hours = today.departures.map((n, h) => ({ n, h }));
  const updated = new Date(today.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="mb-8 grid items-start gap-4 lg:grid-cols-3">
      <section className={`${card} lg:col-span-2`}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Hoje até agora</h2>
          <span className="flex items-center gap-2 text-xs text-slate-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />ao vivo · {updated}</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-5 sm:grid-cols-4">
          <div>
            <p className="text-5xl font-bold leading-none tabular-nums text-slate-900">{formatCount(today.checklists.done)}<span className="text-xl text-slate-500">/{formatCount(today.checklists.expected)}</span></p>
            <p className="mt-2 text-sm text-slate-700">checklists</p>
            <p className={`text-xs ${ck.tone}`}>{ck.text}</p>
          </div>
          <div>
            <p className="text-5xl font-bold leading-none tabular-nums text-brand-600">{today.inRoute.now}</p>
            <p className="mt-2 text-sm text-slate-700">em rota</p>
            <p className={`text-xs ${rt.tone}`}>{rt.text}</p>
          </div>
          <div>
            <p className="text-5xl font-bold leading-none tabular-nums text-amber-600">{today.notStarted.count}</p>
            <p className="mt-2 text-sm text-slate-700">não começaram</p>
            <p className="text-xs text-amber-700">{today.notStarted.late ? `${today.notStarted.late} ${today.notStarted.late === 1 ? 'atrasado' : 'atrasados'} mais de 30 min` : today.notStarted.usesSchedule ? 'pela escala de hoje' : 'motoristas sem checklist ou rota'}</p>
          </div>
          <div>
            <p className="text-5xl font-bold leading-none tabular-nums text-rose-600">{today.fleet.blocked}</p>
            <p className="mt-2 text-sm text-slate-700">veículos bloqueados</p>
            <p className="text-xs text-slate-500">{today.fleet.attention} com NC aberta</p>
          </div>
        </div>
        <div className="mt-6 flex justify-between text-xs text-slate-500"><span>Saídas por hora</span><span>agora: {String(today.hour).padStart(2, '0')}h</span></div>
        <div className="mt-2 flex h-20 items-end gap-1" role="img" aria-label={`Saídas por hora: ${hours.map(({ n, h }) => `${h}h ${n}`).join(', ')}`}>
          {hours.map(({ n, h }) => (
            <div key={h} className="flex flex-1 flex-col items-center gap-1">
              <div className={`w-full rounded-md ${n > 0 && h <= today.hour ? 'bg-emerald-500' : 'bg-slate-200'} ${h === today.hour ? 'ring-2 ring-slate-900' : ''}`} style={{ height: `${Math.max(4, (n / maxBar) * 64)}px` }} title={`${h}h: ${n} ${n === 1 ? 'saída' : 'saídas'}`} />
              <span className={`text-[10px] ${h === today.hour ? 'font-bold text-slate-900' : 'text-slate-500'}`}>{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Para resolver</h2>
          <span className={`text-2xl font-bold tabular-nums ${pendingTotal ? 'text-amber-600' : 'text-brand-600'}`}>{pendingTotal}</span>
        </div>
        {!pending.length ? (
          <p className="mt-4 text-sm text-slate-600">Nada pendente agora.</p>
        ) : (
          <ul className={`mt-2 ${showAll ? 'custom-scrollbar max-h-[26rem] overflow-y-auto pr-1' : ''}`}>
            {(showAll ? pending : pending.slice(0, 5)).map((p) => (
              <li key={p.key} className="flex items-center gap-3 border-t border-slate-100 py-3 first:border-t-0">
                <span className={`h-2 w-2 shrink-0 self-start rounded-full ${DOT[p.tone]} mt-1.5`} aria-hidden="true" />
                <div className="min-w-0 flex-1" title={`${p.title}\n${p.sub}`}><p className="line-clamp-2 break-words text-sm font-semibold text-slate-900">{p.title}</p><p className="line-clamp-2 break-words text-xs text-slate-500">{p.sub}</p></div>
                <Link href={p.href} className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-900 hover:bg-slate-100">{p.action}</Link>
              </li>
            ))}
          </ul>
        )}
        {pending.length > 5 && (
          <button type="button" onClick={() => setShowAll(!showAll)} className="mt-1 w-full rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {showAll ? 'Mostrar menos' : `Ver todos (${pending.length})`}
          </button>
        )}
      </section>

      {today.schedule && (
        <section className={card}>
          <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900">Escala de hoje</h2><Link href="/dashboard/escala" className="text-sm font-semibold text-brand-700 hover:underline">Abrir escala</Link></div>
          <p className="mt-3 text-4xl font-bold tabular-nums text-slate-900">{today.schedule.started}<span className="text-lg text-slate-500">/{today.schedule.scheduled} começaram</span></p>
          <ul className="mt-3 space-y-2">
            {today.schedule.fronts.slice(0, 4).map((f) => {
              const pct = f.scheduled ? Math.round((f.started / f.scheduled) * 100) : 0;
              return (
                <li key={f.name}>
                  <div className="flex justify-between text-xs text-slate-700"><span className="truncate">{f.name}</span><span>{f.started} de {f.scheduled}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-200"><div className={`h-1.5 rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} /></div>
                </li>
              );
            })}
          </ul>
          {!!today.schedule.absences?.length && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ausentes hoje ({today.schedule.absences.length})</p>
              <ul className="mt-1.5 space-y-1">
                {today.schedule.absences.slice(0, 5).map((a) => (
                  <li key={a.driverId} className="flex items-center gap-2 text-sm text-slate-700">
                    <span className="min-w-[2.6rem] rounded bg-amber-100 px-1.5 text-center text-xs font-bold text-amber-900">{a.code}</span>
                    <span className="truncate">{a.name}</span>
                    {(a.label || a.until) && (
                      <span className="ml-auto shrink-0 text-xs text-slate-500">
                        {[a.label, !a.until ? null : a.until === today.day ? 'volta amanhã' : `até ${a.until.slice(8, 10)}/${a.until.slice(5, 7)}`].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {today.schedule.absences.length > 5 && <p className="mt-1 text-xs text-slate-500">e mais {today.schedule.absences.length - 5}. Veja na escala.</p>}
            </div>
          )}
          {today.notStarted.late > 0 && (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
              <span className="flex-1">{today.notStarted.late} {today.notStarted.late === 1 ? 'pessoa atrasada' : 'pessoas atrasadas'} mais de 30 min</span>
              <Link href="/dashboard/escala" className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400">Cobrir falta</Link>
            </div>
          )}
        </section>
      )}

      <section className={`${card} ${today.schedule ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900">Frota</h2><Link href="/dashboard/vehicles" className="text-sm font-semibold text-brand-700 hover:underline">Ver os {today.fleet.total} veículos</Link></div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-emerald-50 p-3"><p className="text-2xl font-bold tabular-nums text-emerald-700">{today.fleet.released}</p><p className="text-xs text-slate-600">liberados</p></div>
          <div className="rounded-2xl bg-amber-50 p-3"><p className="text-2xl font-bold tabular-nums text-amber-700">{today.fleet.attention}</p><p className="text-xs text-slate-600">com atenção</p></div>
          <div className="rounded-2xl bg-rose-50 p-3"><p className="text-2xl font-bold tabular-nums text-rose-700">{today.fleet.blocked}</p><p className="text-xs text-slate-600">bloqueados</p></div>
        </div>
        {today.fleet.list.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {today.fleet.list.map((v) => (
              <Link key={v.id} href="/dashboard/vehicles" className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs hover:bg-slate-100">
                <span className={`h-2 w-2 rounded-full ${v.status === 'BLOQUEADO' ? 'bg-rose-500' : 'bg-amber-500'}`} aria-hidden="true" />
                <strong className="text-slate-900">{v.plate}</strong><span className="max-w-[220px] truncate text-slate-500">{v.reason}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
