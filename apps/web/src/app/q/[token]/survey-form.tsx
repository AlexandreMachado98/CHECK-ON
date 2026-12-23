'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Leaf, LoaderCircle, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';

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
/** Públicos internos (quem trabalha na empresa): primeiro a pessoa diz que é funcionária, depois escolhe o grupo. */
const STAFF = /motorista|colaborador|gestor|gestao|supervis|administrativ|operacional|funcionari|empregad|lideranc/;
const isStaff = (name: string) => STAFF.test(name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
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
    </fieldset>
  );
}

export default function SurveyForm({ token, initialGroup }: { token: string; initialGroup?: string }) {
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [loadError, setLoadError] = useState('');
  const [groupId, setGroupId] = useState('');
  /** Relação com a empresa: 'STAFF' (funcionário, escolhe o grupo depois) ou o id do público externo. */
  const [relation, setRelation] = useState('');
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [extra, setExtra] = useState({ unitName: '', respondentName: '', respondentContact: '', suggestions: '', newTopics: '', website: '' });
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [protocol, setProtocol] = useState('');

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
      })
      .catch((e) => { if (alive) setLoadError(apiErrorMessage(e, 'Questionário não encontrado.')); });
    return () => { alive = false; };
  }, [token, initialGroup]);

  const group = survey?.groups.find((g) => g.id === groupId);
  const items = survey ? itemsOf(survey, group) : [];
  const questionMode = survey?.kind === 'PERGUNTAS';
  const lockedGroup = !!initialGroup && group?.id === initialGroup;
  const staffGroups = survey?.groups.filter((g) => isStaff(g.name)) ?? [];
  const otherGroups = survey?.groups.filter((g) => !isStaff(g.name)) ?? [];
  const noun = questionMode ? 'pergunta' : 'tema';
  const set = (id: string, patch: Partial<Answer>) => setAnswers((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { justification: '' }), ...patch } }));

  function problem(): string {
    if (!group) return relation === 'STAFF' ? 'Escolha o grupo em que você trabalha.' : 'Escolha qual a sua relação com a empresa.';
    const touched = items.filter((t) => answers[t.id]?.impact !== undefined || answers[t.id]?.financial !== undefined);
    const position = (t: Item) => items.indexOf(t) + 1;
    const complete = (t: Item) => (!t.impact || answers[t.id]?.impact !== undefined) && (!t.financial || answers[t.id]?.financial !== undefined);
    const half = touched.find((t) => !complete(t));
    if (half) return `Complete as escalas do ${noun} ${position(half)} (use NA se não souber avaliar).`;
    const missingRequired = items.find((t) => t.required && !complete(t));
    if (missingRequired) return `Responda o ${noun} ${position(missingRequired)}: é obrigatório (use NA se não souber avaliar).`;
    if (!touched.length) return `Responda pelo menos um ${noun}.`;
    if (!questionMode && survey?.requireJustification) {
      const missing = touched.find((t) => !answers[t.id]?.justification.trim());
      if (missing) return `Escreva a justificativa do tema ${position(missing)}.`;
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

          {items.map((t) => (
            <section key={t.id} className="space-y-3 rounded-lg border bg-white p-4">
              <div>
                <p className="text-xs text-slate-500">{t.heading}</p>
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
              {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
              <button type="button" disabled={sending} onClick={() => void submit()} className="h-12 w-full rounded-md bg-emerald-700 font-semibold text-white disabled:opacity-60">{sending ? 'Enviando…' : 'Enviar respostas'}</button>
            </section>
          )}
        </>
      )}
    </>,
  );
}
