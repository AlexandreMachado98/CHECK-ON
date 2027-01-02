'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Leaf, LoaderCircle, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { isStaffGroup } from '@/lib/esg';
import { nOf } from '@/lib/utils';

type PublicTopic = { id: string; code: string; name: string; description: string | null; pillarLabel: string };
type Option = { value: string; label: string };
type PublicQuestion = { id: string; text: string; dimensions: string[]; options: Option[]; required: boolean };
type PublicGroup = { id: string; name: string; focus?: string | null; topics?: PublicTopic[]; questions?: PublicQuestion[] };
type PublicSurvey = {
  kind?: 'TEMAS' | 'PERGUNTAS';
  companyName: string; title: string; description: string | null; anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean;
  unitName: string | null; endsAt: string | null; closed: string | null; groups: PublicGroup[];
};
/** Item avaliado: um tema (questionário por temas) ou uma pergunta (importado), com as escalas que pede. */
type Item = { id: string; heading: string; title: string; description: string | null; impact: boolean; financial: boolean; options: Option[]; required: boolean };
/** undefined = ainda sem resposta; null = "Não se aplica". */
type Answer = { impact?: number | null; financial?: number | null; justification: string };

const DEVICE_KEY = 'checkon-esg-aparelho';
// Públicos internos: primeiro a pessoa diz que é funcionária, depois escolhe o grupo (regra única em lib/esg).
const isStaff = isStaffGroup;
const SCALE: Option[] = [
  { value: '1', label: 'Muito baixa' }, { value: '2', label: 'Baixa' }, { value: '3', label: 'Moderada' },
  { value: '4', label: 'Alta' }, { value: '5', label: 'Crítica' }, { value: 'NA', label: 'Não sei avaliar' },
];
const IMPACT_HELP = 'Qual a relevância desse tema em relação aos impactos sobre as pessoas e o meio ambiente?';
const FINANCIAL_HELP = 'Qual a relevância desse tema em relação aos riscos e oportunidades financeiras para a empresa?';

function itemsOf(survey: PublicSurvey, group: PublicGroup | undefined): Item[] {
  if (!group) return [];
  if (survey.kind === 'PERGUNTAS') {
    return (group.questions ?? []).map((q, i, all) => ({
      id: q.id, heading: `Pergunta ${i + 1} de ${all.length}${q.required ? ' · obrigatória' : ''}`, title: q.text, description: null,
      impact: q.dimensions.includes('IMPACTO'), financial: q.dimensions.includes('FINANCEIRA'), options: q.options.length ? q.options : SCALE, required: q.required,
    }));
  }
  return (group.topics ?? []).map((t, i, all) => ({
    id: t.id, heading: `Tema ${i + 1} de ${all.length} · ${t.pillarLabel} · ${t.code}`, title: t.name, description: t.description,
    impact: true, financial: true, options: SCALE, required: survey.requireAllTopics,
  }));
}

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

function ScaleRow({ label, help, options, value, onChange }: { label: string; help: string; options: Option[]; value: number | null | undefined; onChange: (v: number | null) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-slate-800">{label}</legend>
      <p className="text-xs text-slate-500">{help}</p>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const v = o.value === 'NA' ? null : Number(o.value);
          const on = value === v;
          return (
            <button key={o.value} type="button" aria-pressed={on} aria-label={`${o.value} — ${o.label}`} title={o.label} onClick={() => onChange(v)}
              className={`h-11 rounded-md border font-semibold ${o.value === 'NA' ? 'text-xs' : 'text-base'} ${on ? (o.value === 'NA' ? 'border-slate-700 bg-slate-700 text-white' : 'border-emerald-700 bg-emerald-700 text-white') : 'border-slate-300 bg-white text-slate-800'}`}>{o.value}</button>
          );
        })}
      </div>
      <p className="text-[11px] leading-snug text-slate-500">{options.map((o) => `${o.value} – ${o.label}`).join(' · ')}</p>
      {value !== undefined && <p className="text-xs font-medium text-emerald-800">Sua resposta: {value === null ? 'Não sei avaliar (NA)' : `${value} – ${options.find((o) => o.value === String(value))?.label ?? ''}`}</p>}
    </fieldset>
  );
}

export default function SurveyForm({ token, initialGroup }: { token: string; initialGroup?: string }) {
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [loadError, setLoadError] = useState('');
  // Sem resposta do servidor (internet ou servidor fora): não é problema do link, dá para tentar de novo.
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [groupId, setGroupId] = useState('');
  /** Relação com a empresa: 'STAFF' (funcionário, escolhe o grupo depois) ou o id do público externo. */
  const [relation, setRelation] = useState('');
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [extra, setExtra] = useState({ unitName: '', respondentName: '', respondentContact: '', suggestions: '', newTopics: '', website: '' });
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [protocol, setProtocol] = useState('');
  const [restored, setRestored] = useState(false);
  const [focusId, setFocusId] = useState('');
  const draftKey = `checkon-esg-rascunho-${token}`;

  function restoreDraft(sv: PublicSurvey) {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw) as { groupId: string; relation: string; answers: Record<string, Answer>; extra: typeof extra; at: number };
      if (!d.groupId || Date.now() - d.at > 30 * 86400_000 || !sv.groups.some((g) => g.id === d.groupId)) { localStorage.removeItem(draftKey); return; }
      if ((initialGroup && d.groupId !== initialGroup) || !Object.keys(d.answers ?? {}).length) return;
      setGroupId(d.groupId); setRelation(d.relation); setAnswers(d.answers); setExtra({ ...d.extra, website: '' }); setRestored(true);
    } catch { /* rascunho ilegível: ignora */ }
  }

  useEffect(() => {
    let alive = true;
    api.get<PublicSurvey>(`/public/esg/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!alive) return;
        setSurvey(res.data);
        // Link do público (?publico=): já entra no grupo dele; senão, com um público só, escolhe sozinho.
        const fixed = res.data.groups.find((g) => g.id === initialGroup);
        const only = fixed ?? (res.data.groups.length === 1 ? res.data.groups[0] : null);
        if (only) { setGroupId(only.id); setRelation(isStaff(only.name) ? 'STAFF' : only.id); }
        // Já respondeu neste aparelho: abre no protocolo, sem preencher tudo de novo para ser barrado no fim.
        let sent = '';
        try { sent = localStorage.getItem(`checkon-esg-enviado:${token}`) ?? ''; } catch { /* sem armazenamento */ }
        if (sent) { setProtocol(sent); return; }
        if (!res.data.closed) restoreDraft(res.data);
      })
      .catch((e) => {
        if (!alive) return;
        const status = (e as { response?: { status?: number } }).response?.status;
        const down = !status || status >= 500;
        setOffline(down);
        setLoadError(down ? 'Não foi possível abrir o questionário agora.' : apiErrorMessage(e, 'Questionário não encontrado.'));
      });
    return () => { alive = false; };
    // restoreDraft só lê o rascunho deste link (token); recarregar só quando o link muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, initialGroup, attempt]);

  // Rascunho só neste aparelho: se a página fechar (bateria, ligação), as respostas voltam ao abrir o link de novo.
  useEffect(() => {
    if (!survey || protocol || !groupId) return;
    const timer = setTimeout(() => {
      try {
        if (Object.keys(answers).length) localStorage.setItem(draftKey, JSON.stringify({ groupId, relation, answers, extra: { ...extra, website: '' }, at: Date.now() }));
      } catch { /* sem espaço: segue sem rascunho */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [survey, protocol, groupId, relation, answers, extra, draftKey]);
  // Aviso ao sair com respostas não enviadas.
  useEffect(() => {
    if (protocol || !Object.keys(answers).length) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [answers, protocol]);

  const group = survey?.groups.find((g) => g.id === groupId);
  const items = survey ? itemsOf(survey, group) : [];
  const questionMode = survey?.kind === 'PERGUNTAS';
  const lockedGroup = !!initialGroup && group?.id === initialGroup;
  const staffGroups = survey?.groups.filter((g) => isStaff(g.name)) ?? [];
  const otherGroups = survey?.groups.filter((g) => !isStaff(g.name)) ?? [];
  const noun = questionMode ? 'pergunta' : 'tema';
  const nouns = questionMode ? 'perguntas' : 'temas';
  // "1 pergunta respondida" / "3 temas respondidos".
  const answered = (n: number) => `${questionMode ? 'respondida' : 'respondido'}${n === 1 ? '' : 's'}`;
  // Artigos certos para cada caso ("da pergunta" / "do tema").
  const of = questionMode ? 'da pergunta' : 'do tema';
  const the = questionMode ? 'a pergunta' : 'o tema';
  const one = questionMode ? 'uma pergunta' : 'um tema';
  const set = (id: string, patch: Partial<Answer>) => setAnswers((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { justification: '' }), ...patch } }));
  const isComplete = (t: Item) => (!t.impact || answers[t.id]?.impact !== undefined) && (!t.financial || answers[t.id]?.financial !== undefined);
  const isTouched = (t: Item) => answers[t.id]?.impact !== undefined || answers[t.id]?.financial !== undefined;
  const doneCount = items.filter(isComplete).length;
  const minutes = Math.max(1, Math.round(items.length * (questionMode ? 0.3 : 0.6)));

  /** Primeiro item com problema (para levar a pessoa até ele). */
  function problemItem(): Item | undefined {
    const half = items.find((t) => isTouched(t) && !isComplete(t));
    if (half) return half;
    const req = items.find((t) => t.required && !isComplete(t));
    if (req) return req;
    if (!questionMode && survey?.requireJustification) return items.find((t) => isTouched(t) && !answers[t.id]?.justification.trim());
    return undefined;
  }

  function problem(): string {
    if (!group) return relation === 'STAFF' ? 'Escolha o grupo em que você trabalha.' : 'Escolha qual a sua relação com a empresa.';
    const touched = items.filter((t) => answers[t.id]?.impact !== undefined || answers[t.id]?.financial !== undefined);
    const position = (t: Item) => items.indexOf(t) + 1;
    const complete = (t: Item) => (!t.impact || answers[t.id]?.impact !== undefined) && (!t.financial || answers[t.id]?.financial !== undefined);
    const half = touched.find((t) => !complete(t));
    if (half) return `Complete as escalas ${of} ${position(half)} (use NA se não souber avaliar).`;
    const missingRequired = items.find((t) => t.required && !complete(t));
    if (missingRequired) return `Responda ${the} ${position(missingRequired)}: é ${questionMode ? 'obrigatória' : 'obrigatório'} (use NA se não souber avaliar).`;
    if (!touched.length) return `Responda pelo menos ${one}.`;
    if (!questionMode && survey?.requireJustification) {
      const missing = touched.find((t) => !answers[t.id]?.justification.trim());
      if (missing) return `Escreva a justificativa do tema ${position(missing)}.`;
    }
    if (!survey?.anonymous && extra.respondentName.trim().length < 3) return 'Informe o seu nome.';
    return '';
  }

  async function submit() {
    const p = problem();
    if (p) {
      setError(p);
      const target = problemItem();
      if (target) {
        setFocusId(target.id);
        document.getElementById(`item-${target.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }
    setFocusId('');
    setError('');
    setSending(true);
    try {
      const list = items.filter((t) => answers[t.id]?.impact !== undefined || answers[t.id]?.financial !== undefined).map((t) => ({
        [questionMode ? 'questionId' : 'topicId']: t.id,
        impact: t.impact ? answers[t.id].impact ?? null : null,
        financial: t.financial ? answers[t.id].financial ?? null : null,
        justification: answers[t.id].justification.trim() || null,
      }));
      const { data } = await api.post<{ protocol: string }>(`/public/esg/${encodeURIComponent(token)}`, {
        groupId, answers: list, deviceId: deviceId(), website: extra.website,
        unitName: extra.unitName.trim() || null, suggestions: extra.suggestions.trim() || null, newTopics: extra.newTopics.trim() || null,
        ...(survey!.anonymous ? {} : { respondentName: extra.respondentName.trim(), respondentContact: extra.respondentContact.trim() || null }),
      });
      setProtocol(data.protocol);
      try { localStorage.removeItem(draftKey); localStorage.setItem(`checkon-esg-enviado:${token}`, data.protocol); } catch { /* ignora */ }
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

  // Link errado, trocado ou encerrado: diz de onde é e o que fazer (quem abriu pode não saber quem mandou).
  if (loadError) return shell(
    <div className="rounded-lg border border-rose-200 bg-white p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">CHECK-ON</p>
      <h1 className="mt-1 text-lg font-semibold">Questionário de materialidade</h1>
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
  if (!survey) return shell(<p className="flex items-center justify-center gap-2 py-20 text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" />Carregando…</p>);
  if (protocol) return shell(
    <div className="rounded-lg border border-emerald-200 bg-white p-6 text-center">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
      <h1 className="mt-2 text-lg font-semibold">Respostas enviadas. Obrigado!</h1>
      <p className="mt-1 text-sm text-slate-600">Sua participação ajuda {survey.companyName} a definir os temas prioritários.</p>
      <p className="mt-3 text-sm">Protocolo: <strong className="font-mono">{protocol}</strong></p>
      <p className="mt-3 text-xs text-slate-500">Guarde o protocolo se quiser. Já pode fechar esta página.</p>
    </div>,
  );

  return shell(
    <>
      <header className="space-y-1">
        <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-emerald-700"><Leaf className="h-4 w-4" />{survey.companyName}</p>
        <h1 className="text-xl font-semibold">{survey.title}</h1>
        {survey.description && <p className="whitespace-pre-line text-sm text-slate-600">{survey.description}</p>}
        {survey.endsAt && !survey.closed && <p className="text-xs text-slate-500">Respostas até {new Date(survey.endsAt).toLocaleDateString('pt-BR')}.</p>}
        {restored && !survey.closed && (
          <p className="flex flex-wrap items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
            Recuperamos as respostas que você começou neste aparelho.
            <button type="button" className="underline" onClick={() => { setAnswers({}); setExtra({ unitName: '', respondentName: '', respondentContact: '', suggestions: '', newTopics: '', website: '' }); setRestored(false); try { localStorage.removeItem(draftKey); } catch { /* ignora */ } }}>Começar do zero</button>
          </p>
        )}
      </header>

      {survey.closed ? (
        <div className="rounded-lg border border-amber-200 bg-white p-6 text-center text-sm">{survey.closed}</div>
      ) : (
        <>
          <section className="rounded-lg border bg-white p-4">
            <p className="text-sm text-slate-700">
              {questionMode ? 'Para cada pergunta' : 'Para cada tema'}, avalie duas escalas de 1 (muito baixa) a 5 (crítica): a <strong>materialidade de impacto</strong> (pessoas e meio ambiente) e a <strong>materialidade financeira</strong> (riscos e oportunidades para a empresa). Marque <strong>NA</strong> quando não souber avaliar.
            </p>
            <p className="mt-2 text-sm text-slate-700">É uma consulta da sua percepção: não há resposta certa ou errada, nem nota individual.</p>
            <p className="mt-2 text-xs text-slate-500">{survey.anonymous ? 'Questionário anônimo: não pedimos nome nem contato.' : 'Questionário identificado: seu nome fica registrado com as respostas.'} As respostas individuais só são vistas pela gestão da empresa.</p>
          </section>

          <section className="space-y-2 rounded-lg border bg-white p-4">
            {lockedGroup ? (
              <p className="text-sm">Questionário para: <strong>{group?.name}</strong></p>
            ) : (
              <>
                <label htmlFor="q-relation" className="text-sm font-medium">Qual a sua relação com a empresa?</label>
                <select id="q-relation" className="h-11 w-full rounded-md border border-slate-300 bg-white px-2" value={relation} onChange={(e) => {
                  const v = e.target.value;
                  setRelation(v);
                  setAnswers({});
                  // Funcionário: com um grupo interno só, já entra nele; com vários, escolhe na pergunta seguinte.
                  setGroupId(v === 'STAFF' ? (staffGroups.length === 1 ? staffGroups[0].id : '') : v);
                }}>
                  <option value="">Escolha…</option>
                  {staffGroups.length > 0 && <option value="STAFF">Funcionário(a) da empresa</option>}
                  {otherGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                {relation === 'STAFF' && staffGroups.length > 1 && (
                  <>
                    <label htmlFor="q-group" className="block pt-1 text-sm font-medium">Em qual grupo você trabalha?</label>
                    <select id="q-group" className="h-11 w-full rounded-md border border-slate-300 bg-white px-2" value={groupId} onChange={(e) => { setGroupId(e.target.value); setAnswers({}); }}>
                      <option value="">Escolha o seu grupo…</option>
                      {staffGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </>
                )}
              </>
            )}
            {group?.focus && <p className="text-xs text-slate-600">{group.focus}</p>}
            <label htmlFor="q-unit" className="block pt-1 text-sm font-medium">Unidade / local (opcional)</label>
            <input id="q-unit" className="h-11 w-full rounded-md border border-slate-300 px-2" maxLength={150} placeholder={survey.unitName ?? ''} value={extra.unitName} onChange={(e) => setExtra({ ...extra, unitName: e.target.value })} />
          </section>

          {items.length > 0 && (
            <div className="sticky top-0 z-10 -mx-4 border-b bg-slate-50/95 px-4 py-2 backdrop-blur">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span><strong className="text-slate-900">{doneCount}</strong> de {nOf(items.length, noun, nouns)} {answered(items.length)}</span>
                <span>cerca de {minutes} min</span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-slate-200"><div className="h-1.5 rounded bg-emerald-600 transition-all" style={{ width: `${(doneCount / items.length) * 100}%` }} /></div>
            </div>
          )}

          {items.map((t) => (
            <section key={t.id} id={`item-${t.id}`} className={`scroll-mt-16 space-y-3 rounded-lg border bg-white p-4 ${focusId === t.id ? 'border-rose-400 ring-2 ring-rose-200' : isComplete(t) ? 'border-emerald-300' : isTouched(t) ? 'border-amber-300' : ''}`}>
              <div>
                <p className="flex items-center gap-1 text-xs text-slate-500">{isComplete(t) && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="respondido" />}{t.heading}</p>
                <h2 className="font-semibold">{t.title}</h2>
                {t.description && <p className="text-sm text-slate-600">{t.description}</p>}
              </div>
              {t.impact && <ScaleRow label="Materialidade de impacto" help={IMPACT_HELP} options={t.options} value={answers[t.id]?.impact} onChange={(v) => set(t.id, { impact: v })} />}
              {t.financial && <ScaleRow label="Materialidade financeira" help={FINANCIAL_HELP} options={t.options} value={answers[t.id]?.financial} onChange={(v) => set(t.id, { financial: v })} />}
              {!questionMode && (
                <div>
                  <label htmlFor={`j-${t.id}`} className="text-sm font-medium">Justificativa {survey.requireJustification ? '' : '(opcional)'}</label>
                  <textarea id={`j-${t.id}`} className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={1000} value={answers[t.id]?.justification ?? ''} onChange={(e) => set(t.id, { justification: e.target.value })} />
                </div>
              )}
            </section>
          ))}

          {group && (
            <section className="space-y-3 rounded-lg border bg-white p-4">
              <div>
                <label htmlFor="q-sug" className="text-sm font-medium">{questionMode ? 'Justificativas e sugestões (opcional)' : 'Sugestões e comentários (opcional)'}</label>
                <textarea id="q-sug" className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={2000} value={extra.suggestions} onChange={(e) => setExtra({ ...extra, suggestions: e.target.value })} />
              </div>
              <div>
                <label htmlFor="q-new" className="text-sm font-medium">Outros temas relevantes que ficaram de fora? (opcional)</label>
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
              {items.length > 0 && doneCount < items.length && !error && <p className="text-xs text-slate-500">{doneCount ? `${items.length - doneCount === 1 ? 'Falta' : 'Faltam'} ${nOf(items.length - doneCount, noun, nouns)}. Você pode enviar assim mesmo${items.some((t) => t.required) || survey.requireAllTopics ? ', menos os obrigatórios' : ''}: o que ficar sem resposta não conta na média.` : `Responda pelo menos ${one}.`}</p>}
              {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
              <button type="button" disabled={sending} onClick={() => void submit()} className="h-12 w-full rounded-md bg-emerald-700 font-semibold text-white disabled:opacity-60">{sending ? 'Enviando…' : 'Enviar respostas'}</button>
            </section>
          )}
        </>
      )}
    </>,
  );
}
