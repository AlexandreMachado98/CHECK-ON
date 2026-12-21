'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Leaf, LoaderCircle, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';

type PublicTopic = { id: string; code: string; name: string; description: string | null; pillarLabel: string };
type PublicSurvey = {
  companyName: string; title: string; description: string | null; anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean;
  unitName: string | null; endsAt: string | null; closed: string | null; groups: { id: string; name: string; topics: PublicTopic[] }[];
};
/** undefined = ainda sem resposta; null = "Não se aplica". */
type Answer = { impact?: number | null; financial?: number | null; justification: string };

const DEVICE_KEY = 'checkon-esg-aparelho';
const SCALE: [number, string][] = [[1, 'Muito baixo'], [2, 'Baixo'], [3, 'Moderado'], [4, 'Alto'], [5, 'Muito alto']];

function randomId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`; }
}

/** Identificador aleatório do aparelho (não identifica a pessoa): evita o reenvio pelo mesmo celular. */
function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || id.length < 16) { id = randomId(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch {
    return randomId();
  }
}

function ScaleRow({ label, help, value, onChange }: { label: string; help: string; value: number | null | undefined; onChange: (v: number | null) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-slate-800">{label}</legend>
      <p className="text-xs text-slate-500">{help}</p>
      <div className="grid grid-cols-6 gap-1">
        {SCALE.map(([n, text]) => (
          <button key={n} type="button" aria-pressed={value === n} aria-label={`${n} — ${text}`} title={text} onClick={() => onChange(n)}
            className={`h-11 rounded-md border text-base font-semibold ${value === n ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-800'}`}>{n}</button>
        ))}
        <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} title="Não se aplica"
          className={`h-11 rounded-md border text-xs font-semibold ${value === null ? 'border-slate-700 bg-slate-700 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>NA</button>
      </div>
      <div className="flex justify-between text-[11px] text-slate-500"><span>1 = muito baixo</span><span>5 = muito alto</span></div>
    </fieldset>
  );
}

export default function SurveyForm({ token }: { token: string }) {
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [loadError, setLoadError] = useState('');
  const [groupId, setGroupId] = useState('');
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [extra, setExtra] = useState({ unitName: '', respondentName: '', respondentContact: '', suggestions: '', newTopics: '', website: '' });
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [protocol, setProtocol] = useState('');

  useEffect(() => {
    let alive = true;
    api.get<PublicSurvey>(`/public/esg/${encodeURIComponent(token)}`)
      .then((res) => { if (!alive) return; setSurvey(res.data); if (res.data.groups.length === 1) setGroupId(res.data.groups[0].id); })
      .catch((e) => { if (alive) setLoadError(apiErrorMessage(e, 'Questionário não encontrado.')); });
    return () => { alive = false; };
  }, [token]);

  const group = survey?.groups.find((g) => g.id === groupId);
  const set = (id: string, patch: Partial<Answer>) => setAnswers((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { justification: '' }), ...patch } }));

  function problem(): string {
    if (!group) return 'Escolha o seu público.';
    const touched = group.topics.filter((t) => answers[t.id]?.impact !== undefined || answers[t.id]?.financial !== undefined);
    if (!touched.length) return 'Avalie pelo menos um tema.';
    const half = touched.find((t) => answers[t.id]?.impact === undefined || answers[t.id]?.financial === undefined);
    if (half) return `Complete as duas notas do tema ${half.code} (use NA se não se aplica).`;
    if (survey?.requireAllTopics && touched.length < group.topics.length) return 'Este questionário pede a avaliação de todos os temas (use NA quando não se aplica).';
    if (survey?.requireJustification) {
      const missing = touched.find((t) => !answers[t.id]?.justification.trim());
      if (missing) return `Escreva a justificativa do tema ${missing.code}.`;
    }
    if (!survey?.anonymous && extra.respondentName.trim().length < 3) return 'Informe o seu nome.';
    return '';
  }

  async function submit() {
    const p = problem();
    if (p) { setError(p); return; }
    setError('');
    setSending(true);
    try {
      const list = group!.topics.filter((t) => answers[t.id]?.impact !== undefined).map((t) => ({ topicId: t.id, impact: answers[t.id].impact ?? null, financial: answers[t.id].financial ?? null, justification: answers[t.id].justification.trim() || null }));
      const { data } = await api.post<{ protocol: string }>(`/public/esg/${encodeURIComponent(token)}`, {
        groupId, answers: list, deviceId: deviceId(), website: extra.website,
        unitName: extra.unitName.trim() || null, suggestions: extra.suggestions.trim() || null, newTopics: extra.newTopics.trim() || null,
        ...(survey!.anonymous ? {} : { respondentName: extra.respondentName.trim(), respondentContact: extra.respondentContact.trim() || null }),
      });
      setProtocol(data.protocol);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(apiErrorMessage(e, 'Não foi possível enviar. Tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  const shell = (children: React.ReactNode) => (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 text-slate-900">
      <div className="mx-auto max-w-xl space-y-4">{children}</div>
    </main>
  );

  if (loadError) return shell(<div className="rounded-lg border border-rose-200 bg-white p-6 text-center"><XCircle className="mx-auto h-10 w-10 text-rose-600" /><p className="mt-2 font-medium">{loadError}</p></div>);
  if (!survey) return shell(<p className="flex items-center justify-center gap-2 py-20 text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" />Carregando…</p>);
  if (protocol) return shell(
    <div className="rounded-lg border border-emerald-200 bg-white p-6 text-center">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
      <h1 className="mt-2 text-lg font-semibold">Respostas enviadas. Obrigado!</h1>
      <p className="mt-1 text-sm text-slate-600">Sua participação ajuda {survey.companyName} a definir os temas prioritários.</p>
      <p className="mt-3 text-sm">Protocolo: <strong className="font-mono">{protocol}</strong></p>
    </div>,
  );

  return shell(
    <>
      <header className="space-y-1">
        <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-emerald-700"><Leaf className="h-4 w-4" />{survey.companyName}</p>
        <h1 className="text-xl font-semibold">{survey.title}</h1>
        {survey.description && <p className="whitespace-pre-line text-sm text-slate-600">{survey.description}</p>}
        {survey.endsAt && !survey.closed && <p className="text-xs text-slate-500">Respostas até {new Date(survey.endsAt).toLocaleDateString('pt-BR')}.</p>}
      </header>

      {survey.closed ? (
        <div className="rounded-lg border border-amber-200 bg-white p-6 text-center text-sm">{survey.closed}</div>
      ) : (
        <>
          <section className="rounded-lg border bg-white p-4">
            <p className="text-sm text-slate-700">
              Para cada tema, dê duas notas de 1 a 5: o <strong>impacto</strong> da empresa nas pessoas, no meio ambiente e na sociedade, e o <strong>efeito financeiro</strong> do tema para a empresa (riscos e oportunidades). Marque <strong>NA</strong> quando não se aplica.
            </p>
            <p className="mt-2 text-xs text-slate-500">{survey.anonymous ? 'Questionário anônimo: não pedimos nome nem contato.' : 'Questionário identificado: seu nome fica registrado com as respostas.'} As respostas individuais só são vistas pela gestão da empresa.</p>
          </section>

          <section className="space-y-2 rounded-lg border bg-white p-4">
            <label htmlFor="q-group" className="text-sm font-medium">Você responde como</label>
            <select id="q-group" className="h-11 w-full rounded-md border border-slate-300 bg-white px-2" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Escolha o seu público…</option>
              {survey.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <label htmlFor="q-unit" className="block pt-1 text-sm font-medium">Unidade / local (opcional)</label>
            <input id="q-unit" className="h-11 w-full rounded-md border border-slate-300 px-2" maxLength={150} placeholder={survey.unitName ?? ''} value={extra.unitName} onChange={(e) => setExtra({ ...extra, unitName: e.target.value })} />
          </section>

          {group?.topics.map((t, i) => (
            <section key={t.id} className="space-y-3 rounded-lg border bg-white p-4">
              <div>
                <p className="text-xs text-slate-500">Tema {i + 1} de {group.topics.length} · {t.pillarLabel} · {t.code}</p>
                <h2 className="font-semibold">{t.name}</h2>
                {t.description && <p className="text-sm text-slate-600">{t.description}</p>}
              </div>
              <ScaleRow label="Impacto" help="Quanto a empresa afeta pessoas, meio ambiente ou sociedade neste tema." value={answers[t.id]?.impact} onChange={(v) => set(t.id, { impact: v })} />
              <ScaleRow label="Efeito financeiro" help="Quanto este tema pode afetar resultados, custos, riscos ou oportunidades da empresa." value={answers[t.id]?.financial} onChange={(v) => set(t.id, { financial: v })} />
              <div>
                <label htmlFor={`j-${t.id}`} className="text-sm font-medium">Justificativa {survey.requireJustification ? '' : '(opcional)'}</label>
                <textarea id={`j-${t.id}`} className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={1000} value={answers[t.id]?.justification ?? ''} onChange={(e) => set(t.id, { justification: e.target.value })} />
              </div>
            </section>
          ))}

          {group && (
            <section className="space-y-3 rounded-lg border bg-white p-4">
              <div>
                <label htmlFor="q-sug" className="text-sm font-medium">Sugestões e comentários (opcional)</label>
                <textarea id="q-sug" className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={2000} value={extra.suggestions} onChange={(e) => setExtra({ ...extra, suggestions: e.target.value })} />
              </div>
              <div>
                <label htmlFor="q-new" className="text-sm font-medium">Algum tema importante que ficou de fora? (opcional)</label>
                <textarea id="q-new" className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={2000} value={extra.newTopics} onChange={(e) => setExtra({ ...extra, newTopics: e.target.value })} />
              </div>
              {!survey.anonymous && (
                <>
                  <div>
                    <label htmlFor="q-name" className="text-sm font-medium">Seu nome</label>
                    <input id="q-name" className="h-11 w-full rounded-md border border-slate-300 px-2" maxLength={150} autoComplete="name" value={extra.respondentName} onChange={(e) => setExtra({ ...extra, respondentName: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="q-contact" className="text-sm font-medium">Contato (e-mail ou telefone, opcional)</label>
                    <input id="q-contact" className="h-11 w-full rounded-md border border-slate-300 px-2" maxLength={150} value={extra.respondentContact} onChange={(e) => setExtra({ ...extra, respondentContact: e.target.value })} />
                  </div>
                </>
              )}
              {/* Campo escondido: só robôs preenchem. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="q-website">Site</label>
                <input id="q-website" tabIndex={-1} autoComplete="off" value={extra.website} onChange={(e) => setExtra({ ...extra, website: e.target.value })} />
              </div>
              {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
              <button type="button" disabled={sending} onClick={() => void submit()} className="h-12 w-full rounded-md bg-emerald-700 font-semibold text-white disabled:opacity-60">{sending ? 'Enviando…' : 'Enviar respostas'}</button>
            </section>
          )}
        </>
      )}
    </>,
  );
}
