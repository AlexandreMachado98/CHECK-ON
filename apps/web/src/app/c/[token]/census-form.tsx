'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, LoaderCircle, ShieldCheck, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';

type Question = { id: string; section: string; text: string; type: 'UNICA' | 'MULTIPLA' | 'TEXTO'; options: string[]; required: boolean; group?: boolean };
type PublicCensus = { companyName: string; logoUrl: string | null; title: string; description: string | null; endsAt: string | null; privacyNotice: string; closed: string | null; questions: Question[] };
type Answer = { values: string[]; text: string };

const DEVICE_KEY = 'checkon-censo';
/** O censo é respondido por quem trabalha na empresa: primeiro a relação, depois o grupo (área de atuação). */
const STAFF = 'Funcionário(a) da empresa';

function randomId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`; }
}
/** Identificador aleatório do navegador (não identifica a pessoa; vira hash sem ligação com as respostas). */
function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || id.length < 16) { id = randomId(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch {
    return randomId();
  }
}

/** Este navegador já enviou o censo deste link? Só um aviso local (a barreira de verdade é a da API). */
const sentKey = (token: string) => `checkon-censo-enviado:${token}`;
function alreadySent(token: string): boolean {
  try { return localStorage.getItem(sentKey(token)) === '1'; } catch { return false; }
}
function markSent(token: string) {
  try { localStorage.setItem(sentKey(token), '1'); } catch { /* navegador sem armazenamento: só perde o aviso */ }
}

export default function CensusForm({ token }: { token: string }) {
  const [census, setCensus] = useState<PublicCensus | null>(null);
  const [loadError, setLoadError] = useState('');
  // Sem resposta do servidor (internet ou servidor fora): não é problema do link, dá para tentar de novo.
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [accepted, setAccepted] = useState(false);
  const [relation, setRelation] = useState('');
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [website, setWebsite] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get<PublicCensus>(`/public/censo/${encodeURIComponent(token)}`)
      .then((r) => {
        if (!alive) return;
        setCensus(r.data);
        // Já respondeu neste aparelho: abre no agradecimento, sem preencher tudo de novo para ser barrado no fim.
        if (alreadySent(token)) setDone(true);
      })
      .catch((e) => {
        if (!alive) return;
        const status = (e as { response?: { status?: number } }).response?.status;
        const down = !status || status >= 500;
        setOffline(down);
        setLoadError(down ? 'Não foi possível abrir o censo agora.' : apiErrorMessage(e, 'Censo não encontrado.'));
      });
    return () => { alive = false; };
  }, [token, attempt]);

  const get = (id: string): Answer => answers[id] ?? { values: [], text: '' };
  const choose = (q: Question, option: string) => setAnswers((prev) => {
    const cur = prev[q.id] ?? { values: [], text: '' };
    // "Prefiro não responder" não se mistura com outras alternativas na múltipla escolha.
    const preferNot = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().startsWith('prefiro nao responder');
    const values = q.type === 'UNICA' ? [option]
      : cur.values.includes(option) ? cur.values.filter((v) => v !== option)
      : preferNot(option) ? [option] : [...cur.values.filter((v) => !preferNot(v)), option];
    return { ...prev, [q.id]: { ...cur, values } };
  });

  async function submit() {
    if (!census) return;
    if (!relation) { setError('Responda qual a sua relação com a empresa.'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const groupQ = census.questions.find((q) => q.group);
    if (groupQ?.required && !get(groupQ.id).values.length) { setError('Escolha o grupo em que você trabalha (pode escolher "Prefiro não responder").'); return; }
    const numbered = census.questions.filter((q) => !q.group);
    const missing = numbered.findIndex((q) => q.required && !get(q.id).values.length);
    if (missing >= 0) { setError(`Responda a pergunta ${missing + 1} (pode escolher "Prefiro não responder").`); return; }
    const list = census.questions.map((q) => ({ questionId: q.id, values: get(q.id).values, text: q.type === 'TEXTO' ? get(q.id).text.trim() || null : null })).filter((a) => a.values.length || a.text);
    if (!list.length) { setError('Responda pelo menos uma pergunta.'); return; }
    setError('');
    setSending(true);
    try {
      await api.post(`/public/censo/${encodeURIComponent(token)}`, { answers: list, deviceId: deviceId(), website });
      // Confirmação só depois de a API gravar.
      markSent(token);
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (e) {
      // 409: este navegador já tinha respondido (ex.: aviso local apagado): mostra o agradecimento.
      if ((e as { response?: { status?: number } }).response?.status === 409) {
        markSent(token);
        setDone(true);
        window.scrollTo({ top: 0 });
        return;
      }
      setError(apiErrorMessage(e, 'Não foi possível enviar. Tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  const shell = (children: React.ReactNode) => <main className="min-h-dvh bg-slate-50 px-4 py-6 text-slate-900"><div className="mx-auto max-w-xl space-y-4">{children}</div></main>;
  // Link errado, trocado ou encerrado: diz de onde é e o que fazer (quem abriu pode não saber quem mandou).
  if (loadError) return shell(
    <div className="rounded-lg border border-rose-200 bg-white p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">CHECK-ON</p>
      <h1 className="mt-1 text-lg font-semibold">Censo de Diversidade e Inclusão</h1>
      <XCircle className="mx-auto mt-4 h-10 w-10 text-rose-600" />
      <p role="alert" className="mt-2 font-medium">{loadError}</p>
      {offline ? (
        <>
          <p className="mt-2 text-sm text-slate-600">Confira a internet e tente de novo em instantes.</p>
          <button type="button" onClick={() => { setLoadError(''); setOffline(false); setAttempt((n) => n + 1); }} className="mt-4 h-11 rounded-md bg-emerald-700 px-5 font-semibold text-white">Tentar de novo</button>
        </>
      ) : <p className="mt-2 text-sm text-slate-600">Confira se o link está completo. Se continuar assim, peça um novo link a quem enviou.</p>}
    </div>
  );
  if (!census) return shell(<p className="flex items-center justify-center gap-2 py-20 text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" />Carregando…</p>);
  const header = (
    <header className="space-y-2 text-center">
      {census.logoUrl && (
        <img src={census.logoUrl} alt={`Logo ${census.companyName}`} className="mx-auto max-h-16 max-w-[60%] object-contain" />
      )}
      <h1 className="text-xl font-semibold">{census.title}</h1>
      {census.endsAt && !census.closed && !done && <p className="text-xs text-slate-500">Participe até {new Date(census.endsAt).toLocaleDateString('pt-BR')}.</p>}
    </header>
  );
  if (done) return shell(<>{header}<div className="rounded-lg border border-emerald-200 bg-white p-6 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" /><h2 className="mt-2 text-lg font-semibold">Respostas registradas. Obrigado!</h2><p className="mt-1 text-sm text-slate-600">Sua participação é anônima e ajuda {census.companyName} a construir um ambiente mais respeitoso, inclusivo e igualitário.</p></div></>);
  if (census.closed) return shell(<>{header}<div className="rounded-lg border border-amber-200 bg-white p-6 text-center text-sm">{census.closed}</div></>);
  if (!accepted) return shell(
    <>
      {header}
      {census.description && <p className="whitespace-pre-line rounded-lg border bg-white p-4 text-sm text-slate-700">{census.description}</p>}
      <section className="space-y-3 rounded-lg border bg-white p-4">
        <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-emerald-700" />Aviso de privacidade</h2>
        <p className="whitespace-pre-line text-sm text-slate-700">{census.privacyNotice}</p>
        <button type="button" onClick={() => setAccepted(true)} className="h-12 w-full rounded-md bg-emerald-700 font-semibold text-white">Li e quero participar</button>
        <p className="text-center text-xs text-slate-500">A participação é voluntária: se não quiser responder, basta fechar esta página.</p>
      </section>
    </>,
  );

  const groupQ = census.questions.find((q) => q.group);
  const numbered = census.questions.filter((q) => !q.group);
  return shell(
    <>
      {header}
      <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">Anônimo: não pedimos nome, CPF, matrícula, telefone ou e-mail. Todas as perguntas aceitam &quot;Prefiro não responder&quot;. Não há resposta certa ou errada.</p>
      <fieldset className="space-y-2 rounded-lg border bg-white p-4">
        <legend className="sr-only">Qual a sua relação com a empresa?</legend>
        <p className="font-medium">Qual a sua relação com a empresa?</p>
        <label className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm ${relation === STAFF ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200'}`}>
          <input type="radio" name="c-relation" checked={relation === STAFF} onChange={() => { setRelation(STAFF); setError(''); }} className="h-4 w-4" />
          {STAFF}
        </label>
        {relation === STAFF && groupQ && (
          <div className="space-y-1.5 pt-2">
            <p className="font-medium">{groupQ.text}</p>
            {groupQ.options.map((o) => {
              const on = get(groupQ.id).values.includes(o);
              return (
                <label key={o} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200'}`}>
                  <input type="radio" name={groupQ.id} checked={on} onChange={() => choose(groupQ, o)} className="h-4 w-4" />
                  {o}
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
      {relation && numbered.map((q, i) => {
        const showSection = i === 0 || numbered[i - 1].section !== q.section;
        const a = get(q.id);
        return (
          <div key={q.id} className="space-y-2">
            {showSection && <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-emerald-800">{q.section}</h2>}
            <fieldset className="space-y-2 rounded-lg border bg-white p-4">
              <legend className="sr-only">{q.text}</legend>
              <p className="text-xs text-slate-500">Pergunta {i + 1} de {numbered.length}{q.type === 'MULTIPLA' ? ' · pode marcar mais de uma' : ''}{q.required ? ' · responda (vale "Prefiro não responder")' : ' · opcional'}</p>
              <p className="font-medium">{q.text}</p>
              {q.type === 'TEXTO' ? (
                <>
                  <textarea aria-label={q.text} rows={3} maxLength={1000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={a.text} onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: { values: [], text: e.target.value } }))} />
                  <p className="text-xs text-slate-500">Não escreva nomes nem dados que identifiquem você ou outras pessoas.</p>
                </>
              ) : (
                <div className="space-y-1.5">
                  {q.options.map((o) => {
                    const on = a.values.includes(o);
                    return (
                      <label key={o} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200'}`}>
                        <input type={q.type === 'UNICA' ? 'radio' : 'checkbox'} name={q.id} checked={on} onChange={() => choose(q, o)} className="h-4 w-4" />
                        {o}
                      </label>
                    );
                  })}
                  {a.values.length > 0 && q.type === 'UNICA' && !q.required && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: { values: [], text: '' } }))}>limpar resposta</button>}
                </div>
              )}
            </fieldset>
          </div>
        );
      })}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="c-website">Site</label>
        <input id="c-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
      {relation && <button type="button" disabled={sending} onClick={() => void submit()} className="h-12 w-full rounded-md bg-emerald-700 font-semibold text-white disabled:opacity-60">{sending ? 'Enviando…' : 'Enviar respostas'}</button>}
    </>,
  );
}
