'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { AlertTriangle, BadgeCheck, Building2, CalendarDays, CarFront, ClipboardCheck, Fingerprint, KeyRound, LoaderCircle, Search, ShieldAlert, ShieldCheck, UserRound } from 'lucide-react';
import api from '@/lib/api';

type Status = 'VALIDA' | 'ALTERADA' | 'INVALIDA' | 'CHAVE_ANTERIOR' | 'EXCLUIDA' | 'REVOGADA';

interface Verification {
  code: string;
  status: Status;
  signer: { name: string; roleLabel: string; email: string | null };
  signedAt: string;
  methodLabel: string;
  authentication: string;
  contentHash: string;
  companyName: string | null;
  checklist: { completedAt: string | null; vehicle: string | null; templateName: string | null; driverName: string | null } | null;
  signatures: { userName: string; roleLabel: string; method: string; signedAt: string; current: boolean; revoked?: boolean }[];
  revoked: { at: string; byName: string | null; reason: string | null } | null;
  sealKey: { id: string | null; algorithm: string; publicKey: string };
  verifiedAt: string;
}

const STATUS: Record<Status, { title: string; text: string; tone: 'ok' | 'warn' | 'bad' }> = {
  VALIDA: { title: 'Assinatura válida', text: 'A assinatura existe, o selo da plataforma confere e o checklist continua igual ao que foi assinado.', tone: 'ok' },
  ALTERADA: { title: 'Checklist alterado depois da assinatura', text: 'A assinatura existe, mas o conteúdo do checklist mudou depois que foi assinado. O documento que você tem pode não corresponder ao assinado.', tone: 'bad' },
  INVALIDA: { title: 'Assinatura inválida', text: 'O selo da plataforma não confere: o registro desta assinatura foi alterado. Não considere o documento como assinado.', tone: 'bad' },
  CHAVE_ANTERIOR: { title: 'Assinatura de chave anterior', text: 'A assinatura existe e o checklist continua igual, mas o selo foi feito com uma chave anterior da plataforma. Confirme com a empresa.', tone: 'warn' },
  EXCLUIDA: { title: 'Inspeção excluída', text: 'A assinatura existiu, mas a inspeção foi excluída pela empresa depois.', tone: 'warn' },
  REVOGADA: { title: 'Assinatura excluída', text: 'Esta assinatura existiu, mas foi excluída depois. Não considere o documento como assinado por esta pessoa.', tone: 'bad' },
};

const fmt = (value: string | null | undefined, pattern = "dd/MM/yyyy 'às' HH:mm:ss") => (value ? format(new Date(value), pattern) : '—');

function Row({ icon, label, value, mono = false }: { icon: React.ReactNode; label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</p>
        <p className={`mt-0.5 break-words text-sm font-medium leading-5 text-slate-800 ${mono ? 'font-mono text-xs' : ''}`}>{value || '—'}</p>
      </div>
    </div>
  );
}

function CodeForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        const clean = value.toUpperCase().replace(/[^0-9A-Z]/g, '');
        if (clean) router.push(`/assinatura/${clean.match(/.{1,4}/g)!.join('-')}`);
      }}
    >
      <label htmlFor="code" className="sr-only">Código de verificação</label>
      <input
        id="code"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="XXXX-XXXX-XXXX-XXXX"
        autoComplete="off"
        spellCheck={false}
        className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase tracking-wider text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
      />
      <button type="submit" className="inline-flex h-11 items-center justify-center rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">
        <Search className="mr-2 h-4 w-4" aria-hidden="true" />Verificar
      </button>
    </form>
  );
}

/** Verificação pública da assinatura digital da conferência do checklist (QR Code e código do PDF). */
export default function SignatureVerification({ code }: { code: string | null }) {
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'notfound' | 'error'>(code ? 'loading' : 'idle');
  const [data, setData] = useState<Verification | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!code) return;
    let active = true;
    api.get<Verification>(`/public/assinaturas/${encodeURIComponent(code)}`)
      .then((res) => { if (active) { setData(res.data); setState('ready'); } })
      .catch((error: { response?: { status?: number; data?: { message?: string } } }) => {
        if (!active) return;
        setMessage(error.response?.data?.message ?? '');
        setState(error.response?.status === 404 ? 'notfound' : 'error');
      });
    return () => { active = false; };
  }, [code]);

  const status = data ? STATUS[data.status] : null;
  const tone = status?.tone;

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-brand-50 via-slate-50 to-slate-100 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-signal-400 shadow-md shadow-slate-900/10">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-extrabold tracking-wide text-slate-900">CHECK-ON</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500">Verificação de assinatura digital</p>
            </div>
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-white/80 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 sm:inline-flex">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Consulta pública
          </span>
        </header>

        {state === 'idle' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-bold text-slate-900">Verificar assinatura</h1>
            <p className="mt-1 text-sm leading-6 text-slate-600">Digite o código de verificação impresso no selo &quot;Documento assinado digitalmente&quot; do PDF da inspeção, ou aponte a câmera para o QR Code do selo.</p>
            <div className="mt-5"><CodeForm /></div>
          </section>
        )}

        {state === 'loading' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
            <LoaderCircle className="mx-auto h-7 w-7 animate-spin text-brand-600" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-slate-600">Verificando a assinatura…</p>
          </section>
        )}

        {(state === 'notfound' || state === 'error') && (
          <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-12">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600"><AlertTriangle className="h-7 w-7" aria-hidden="true" /></span>
            <h1 className="mt-5 text-xl font-bold text-slate-900">{state === 'notfound' ? 'Assinatura não encontrada' : 'Não foi possível verificar'}</h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
              {state === 'notfound' ? 'Confira o código: são 16 letras e números, como no selo do PDF.' : message || 'A consulta não foi concluída. Verifique a conexão e tente novamente.'}
            </p>
            <div className="mx-auto mt-6 max-w-md"><CodeForm initial={code ?? ''} /></div>
          </section>
        )}

        {state === 'ready' && data && status && (
          <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/5">
            <div className={`px-5 py-6 sm:px-8 ${tone === 'ok' ? 'bg-gradient-to-br from-emerald-700 to-emerald-900' : tone === 'warn' ? 'bg-gradient-to-br from-amber-600 to-amber-800' : 'bg-gradient-to-br from-rose-700 to-rose-900'} text-white`}>
              <div className="flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  {tone === 'ok' ? <ShieldCheck className="h-7 w-7" aria-hidden="true" /> : <ShieldAlert className="h-7 w-7" aria-hidden="true" />}
                </span>
                <div>
                  <h1 className="text-xl font-bold leading-tight sm:text-2xl">{status.title}</h1>
                  <p className="mt-1 text-sm leading-6 text-white/85">{status.text}</p>
                </div>
              </div>
            </div>

            <div className="space-y-6 p-5 sm:p-8">
              {data.revoked && (
                <section className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900">
                  <p className="font-semibold">Excluída{data.revoked.byName ? ` por ${data.revoked.byName}` : ''} em {fmt(data.revoked.at)}.</p>
                  {data.revoked.reason && <p>Motivo: {data.revoked.reason}</p>}
                </section>
              )}
              <section>
                <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Quem assinou</h2>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <Row icon={<UserRound />} label="Assinante" value={data.signer.name} />
                  <Row icon={<BadgeCheck />} label="Perfil" value={data.signer.roleLabel} />
                  <Row icon={<CalendarDays />} label="Data e hora" value={fmt(data.signedAt)} />
                  <Row icon={<KeyRound />} label="Tipo e autenticação" value={`${data.methodLabel} · ${data.authentication}`} />
                  {data.signer.email && <Row icon={<UserRound />} label="E-mail" value={data.signer.email} />}
                  <Row icon={<Fingerprint />} label="Código de verificação" value={data.code} mono />
                </div>
              </section>

              {data.checklist && (
                <section className="border-t border-slate-100 pt-6">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Documento assinado</h2>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <Row icon={<Building2 />} label="Empresa" value={data.companyName} />
                    <Row icon={<ClipboardCheck />} label="Checklist" value={data.checklist.templateName} />
                    <Row icon={<CarFront />} label="Veículo" value={data.checklist.vehicle} />
                    <Row icon={<UserRound />} label="Colaborador" value={data.checklist.driverName} />
                    <Row icon={<CalendarDays />} label="Concluído em" value={fmt(data.checklist.completedAt, "dd/MM/yyyy 'às' HH:mm")} />
                    <Row icon={<Fingerprint />} label="Código do conteúdo (SHA-256)" value={data.contentHash} mono />
                  </div>
                </section>
              )}

              {(data.signatures.length > 1 || data.signatures.some((x) => x.revoked && !x.current)) && (
                <section className="border-t border-slate-100 pt-6">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Todas as assinaturas da inspeção</h2>
                  <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {data.signatures.map((s) => (
                      <li key={`${s.userName}-${s.signedAt}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span className="font-medium text-slate-800">{s.userName} <span className="font-normal text-slate-500">· {s.roleLabel}</span>{s.current && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">esta</span>}</span>
                        <span className="text-xs text-slate-500">{fmt(s.signedAt, "dd/MM/yyyy 'às' HH:mm")}{s.method === 'IMAGEM' ? ' · desenhada' : ''}{s.revoked ? ' · excluída' : ''}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="rounded-lg bg-slate-50 p-4 text-xs leading-5 text-slate-600">
                <p>
                  Assinatura eletrônica avançada (Lei 14.063/2020, art. 4º, II): o assinante entrou com a própria conta e confirmou a senha no momento
                  da assinatura. A plataforma CHECK-ON sela os dados da assinatura com {data.sealKey.algorithm} (chave {data.sealKey.id ?? '—'}) e guarda o
                  código SHA-256 do conteúdo do checklist: se qualquer um dos dois mudar, esta página mostra.
                </p>
                <p className="mt-2 text-slate-400">Verificado em {fmt(data.verifiedAt)}.</p>
              </section>
            </div>
          </article>
        )}
      </div>
    </main>
  );
}
