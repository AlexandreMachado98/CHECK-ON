'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BadgeCheck, Bus, CheckCircle2, ChevronRight, Lightbulb, LoaderCircle, MapPin, ShieldCheck, Star, ThumbsUp, TriangleAlert, UserRound, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { toggleTag, type TagGroups } from '@/lib/driving';
import { useHydrated } from '@/lib/use-stored-user';
import { apiErrorMessage } from '@/lib/types';
import { Avatar } from '@/components/avatar';

type DriverOption = { checklistId: string; driverName: string; plate: string; prefix: string | null; model: string | null; completedAt: string | null };
type PublicVehicle = {
  companyName: string;
  vehicle: { plate: string; prefix: string | null; model: string | null };
  current: DriverOption | null;
  others: DriverOption[];
  tags: Record<string, string>;
  /** API antiga não manda: todos os pontos viram "de atenção". */
  tagGroups?: TagGroups;
  /** Quem dirige agora (rota de hoje ou checklist), com o link do crachá público. */
  driver?: { name: string; avatar: string | null; jobTitle: string | null; badgeToken: string | null } | null;
  /** Rota de hoje do veículo (sem km). */
  route?: { kind: 'IDA' | 'VOLTA'; originName: string | null; destinationName: string | null; workFront: string | null; startedAt: string; endedAt: string | null; status: 'EM_ANDAMENTO' | 'CONCLUIDA' } | null;
  /** Quadro de segurança: checklist de hoje, eletromecânica e situação (API antiga não manda). */
  safety?: {
    checklistToday: { at: string | null; driverName: string } | null;
    electromechanical: { state: 'SEM_REGISTRO' | 'EM_DIA' | 'VENCE_EM_BREVE' | 'VENCIDA' | 'LIBERADA'; expiresAt: string | null };
    status: 'LIBERADO' | 'ATENCAO' | 'BLOQUEADO';
  };
};
type Step = 'menu' | 'driver' | 'rate' | 'done' | 'suggest' | 'suggested';
type SavedSuggestion = { protocol: string; followToken: string; at: string };

const RATINGS = ['Péssima', 'Ruim', 'Regular', 'Boa', 'Ótima'];
const DEVICE_KEY = 'checkon-passageiro';
const SUGGESTIONS_KEY = 'checkon-sugestoes';
const CATEGORIES: [string, string][] = [
  ['CONFORTO', 'Conforto'],
  ['HORARIO', 'Horário'],
  ['ROTA', 'Rota ou itinerário'],
  ['SEGURANCA', 'Segurança'],
  ['LIMPEZA', 'Limpeza'],
  ['OUTRO', 'Outro assunto'],
];

/** Protocolos enviados deste aparelho, para o passageiro voltar a acompanhar (o mais novo primeiro). */
function savedSuggestions(): SavedSuggestion[] {
  try {
    const list = JSON.parse(localStorage.getItem(SUGGESTIONS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((s) => s && typeof s.protocol === 'string' && typeof s.followToken === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

function saveSuggestion(item: SavedSuggestion) {
  try {
    localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify([item, ...savedSuggestions()].slice(0, 10)));
  } catch {
    // Sem armazenamento: o protocolo continua na tela para anotar.
  }
}

/** Identificador aleatório do aparelho (só para não repetir a avaliação); sem armazenamento, segue sem ele. */
function deviceId(): string | undefined {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const vehicleLine = (o: { plate: string; prefix: string | null; model: string | null }) => [o.prefix && `Prefixo ${o.prefix}`, o.plate, o.model].filter(Boolean).join(' · ');

const brDay = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

type Safety = NonNullable<PublicVehicle['safety']>;

/** Uma linha do quadro: ícone de ok/alerta, título e detalhe. */
function SafetyLine({ ok, warn, title, detail }: { ok: boolean; warn?: boolean; title: string; detail: string }) {
  const Icon = ok ? CheckCircle2 : warn ? TriangleAlert : XCircle;
  const color = ok ? 'text-emerald-700' : warn ? 'text-amber-700' : 'text-rose-700';
  return (
    <li className="flex items-start gap-2.5">
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} aria-hidden="true" />
      <span>
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className={`block text-sm ${ok ? 'text-slate-700' : warn ? 'text-amber-900' : 'text-rose-800'}`}>{detail}</span>
      </span>
    </li>
  );
}

/**
 * Segurança deste veículo para o passageiro: se o checklist de hoje foi feito, a validade da
 * inspeção eletromecânica e a situação (liberado ou bloqueado). Algo errado: botão para avisar a
 * empresa (abre a sugestão já como Segurança).
 */
function SafetyPanel({ safety, onReport }: { safety: Safety; onReport: (message: string) => void }) {
  const em = safety.electromechanical;
  const checklist = safety.checklistToday;
  const blocked = safety.status === 'BLOQUEADO';
  const emLine = {
    EM_DIA: { ok: true, title: 'Inspeção eletromecânica em dia', detail: `Válida até ${brDay(em.expiresAt)}.` },
    VENCE_EM_BREVE: { ok: true, title: 'Inspeção eletromecânica em dia', detail: `Válida até ${brDay(em.expiresAt)}.` },
    LIBERADA: { ok: false, warn: true, title: 'Inspeção eletromecânica vencida', detail: `Venceu em ${brDay(em.expiresAt)}; a empresa liberou o veículo provisoriamente.` },
    VENCIDA: { ok: false, title: 'Inspeção eletromecânica vencida', detail: `Venceu em ${brDay(em.expiresAt)}.` },
    SEM_REGISTRO: { ok: false, warn: true, title: 'Inspeção eletromecânica', detail: 'Não registrada no sistema.' },
  }[em.state];
  const problem = blocked
    ? 'Veículo circulando bloqueado para uso.'
    : !checklist
      ? 'Veículo circulando sem o checklist de hoje.'
      : em.state === 'VENCIDA'
        ? 'Veículo circulando com a inspeção eletromecânica vencida.'
        : null;
  return (
    <section aria-labelledby="safety-title" className={`mb-5 rounded-lg border p-4 ${blocked || !checklist ? 'border-rose-200 bg-rose-50/60' : 'border-emerald-200 bg-emerald-50/50'}`}>
      <h2 id="safety-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
        <ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden="true" /> Segurança deste veículo
      </h2>
      <ul className="mt-3 space-y-3">
        <SafetyLine
          ok={!!checklist}
          title={checklist ? 'Checklist de hoje feito' : 'Checklist de hoje não feito'}
          detail={checklist ? `Às ${time(checklist.at)}, por ${checklist.driverName}.` : 'O motorista ainda não registrou a inspeção do veículo hoje.'}
        />
        <SafetyLine {...emLine} />
        <SafetyLine
          ok={!blocked}
          warn={safety.status === 'ATENCAO'}
          title={blocked ? 'Bloqueado para circular' : 'Liberado para circular'}
          detail={blocked ? 'Este veículo não deveria estar em uso agora.' : safety.status === 'ATENCAO' ? 'Com um item em acompanhamento pela manutenção.' : 'Sem pendências de segurança.'}
        />
      </ul>
      {problem && (
        <button
          type="button"
          onClick={() => onReport(`${problem} Avisei pelo QR Code do veículo.`)}
          className="mt-4 w-full rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800"
        >
          Avisar a empresa
        </button>
      )}
    </section>
  );
}

/** Página do passageiro: "Como estou dirigindo?" (identifica o motorista pelo checklist do dia). */
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Quem está dirigindo agora: foto, nome, função e o crachá público (verificação da empresa). */
function DriverCard({ driver }: { driver: NonNullable<PublicVehicle['driver']> }) {
  return (
    <section aria-label="Motorista" className="mb-4 flex items-center gap-3 rounded-lg border border-slate-200 p-3">
      <Avatar emoji={driver.avatar} name={driver.name} className="h-14 w-14 rounded-full text-3xl" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Motorista agora</p>
        <p className="truncate text-base font-bold text-slate-900">{driver.name}</p>
        {driver.jobTitle && <p className="text-sm text-slate-600">{driver.jobTitle}</p>}
      </div>
      {driver.badgeToken && (
        <Link href={`/badge/${driver.badgeToken}`} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
          <BadgeCheck className="h-4 w-4" aria-hidden="true" />Ver crachá
        </Link>
      )}
    </section>
  );
}

/** Rota de hoje: para onde vai (ou de onde volta), a frente de trabalho e o horário. */
function RouteCard({ route }: { route: NonNullable<PublicVehicle['route']> }) {
  const where = route.kind === 'IDA' ? `Para ${route.destinationName ?? 'o destino'}` : `Volta de ${route.originName ?? 'destino'}${route.destinationName ? ` para ${route.destinationName}` : ''}`;
  const open = route.status === 'EM_ANDAMENTO';
  return (
    <section aria-label="Rota de hoje" className="mb-4 rounded-lg border border-slate-200 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />Rota de hoje
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold ${open ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{open ? 'Em andamento' : 'Concluída'}</span>
      </p>
      <p className="mt-1 text-base font-semibold text-slate-900">{where}</p>
      <p className="text-sm text-slate-600">
        {route.workFront ? `${route.workFront} · ` : ''}saída às {hhmm(route.startedAt)}{route.endedAt ? ` · chegada às ${hhmm(route.endedAt)}` : ''}
      </p>
    </section>
  );
}

export default function PassengerPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicVehicle | null>(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<Step>('menu');
  const [driver, setDriver] = useState<DriverOption | null>(null);
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [contact, setContact] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [created, setCreated] = useState<SavedSuggestion | null>(null);
  // Aviso da tela "obrigado": calculado ao enviar, porque o formulário é limpo logo depois.
  const [serious, setSerious] = useState(false);
  // Protocolos guardados neste celular: lidos depois da hidratação (só existem no navegador).
  const hydrated = useHydrated();
  const mine = hydrated ? savedSuggestions() : [];

  useEffect(() => {
    api.get<PublicVehicle>(`/public/vehicles/${encodeURIComponent(token)}`)
      .then((res) => setData(res.data))
      .catch((err) => {
        // Sem resposta (ou erro do servidor): é a conexão, e vale tentar de novo sem ler o QR outra vez.
        const status = (err as { response?: { status?: number } }).response?.status;
        const down = !status || status >= 500;
        setOffline(down);
        setError(down ? 'Não foi possível abrir esta página agora. Confira a internet e tente de novo.' : apiErrorMessage(err, 'Não foi possível abrir esta página.'));
      });
  }, [token, attempt]);

  // Cada etapa entra no histórico do navegador. A página abre direto pelo QR Code, e sem isso o botão
  // Voltar do celular fechava o navegador. `depth` conta quantas etapas há acima do início.
  useEffect(() => {
    // Volta de outra página (ex.: acompanhar a sugestão): recomeça no início, sem etapa antiga no histórico.
    window.history.replaceState({ step: 'menu', depth: 0 }, '', window.location.href);
    const onPop = (event: PopStateEvent) => setStep((event.state?.step as Step | undefined) ?? 'menu');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function depth(): number {
    return (window.history.state?.depth as number | undefined) ?? 0;
  }

  /** Abre a próxima etapa como uma entrada nova do histórico (o Voltar do navegador volta para a anterior). */
  function go(next: Step) {
    setSendError('');
    window.history.pushState({ step: next, depth: depth() + 1 }, '', window.location.href);
    setStep(next);
  }

  /** Troca a etapa atual sem criar entrada (depois de enviar, o Voltar não reabre o formulário preenchido). */
  function finish(next: Step) {
    window.history.replaceState({ step: next, depth: depth() }, '', window.location.href);
    setStep(next);
  }

  /** Volta uma etapa, como o botão do navegador. */
  function goBack(fallback: Step) {
    if (depth() > 0) window.history.back();
    else setStep(fallback);
  }

  /** Volta direto ao início, passando por cima das etapas intermediárias. */
  function goHome() {
    const d = depth();
    if (d > 0) window.history.go(-d);
    else setStep('menu');
  }

  function chooseDriver(option: DriverOption | null) {
    setDriver(option);
    go('rate');
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!rating) { setSendError('Escolha uma nota de 1 a 5 estrelas.'); return; }
    setSending(true);
    setSendError('');
    try {
      await api.post(`/public/vehicles/${encodeURIComponent(token)}/driving`, {
        ...(driver ? { checklistId: driver.checklistId } : {}),
        rating,
        tags,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(contact.trim() ? { contact: contact.trim() } : {}),
        deviceId: deviceId(),
      });
      // Formulário limpo: voltar pelo navegador não deixa reenviar a mesma avaliação.
      setSerious(rating <= 2 || tags.includes('CELULAR'));
      setRating(0);
      setTags([]);
      setComment('');
      setContact('');
      setDriver(null);
      finish('done');
    } catch (err) {
      setSendError(apiErrorMessage(err, 'Não foi possível enviar. Confira a internet e tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  async function sendSuggestion(e: React.FormEvent) {
    e.preventDefault();
    if (!category) { setSendError('Escolha o assunto da sugestão.'); return; }
    if (text.trim().length < 10) { setSendError('Conte um pouco mais (pelo menos 10 caracteres).'); return; }
    setSending(true);
    setSendError('');
    try {
      const res = await api.post<{ protocol: string; followToken: string }>(`/public/vehicles/${encodeURIComponent(token)}/suggestions`, {
        category,
        text: text.trim(),
        ...(contact.trim() ? { contact: contact.trim() } : {}),
        deviceId: deviceId(),
      });
      const item = { ...res.data, at: new Date().toISOString() };
      saveSuggestion(item);
      setCreated(item);
      setCategory('');
      setText('');
      setContact('');
      finish('suggested');
    } catch (err) {
      setSendError(apiErrorMessage(err, 'Não foi possível enviar. Confira a internet e tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  const back = (to: Step) => (
    <button type="button" onClick={() => goBack(to)} className="mb-3 inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" /> Voltar
    </button>
  );

  return (
    <main className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-brand-700 px-4 pb-6 pt-5 text-white">
        <div className="mx-auto max-w-md">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-100">CHECK-ON</p>
          <h1 className="mt-1 text-xl font-bold">{data?.companyName ?? 'Canal do passageiro'}</h1>
          {data && (
            <p className="mt-1 flex items-center text-sm text-brand-50">
              <Bus className="mr-1.5 h-4 w-4 shrink-0" aria-hidden="true" /> {vehicleLine(data.vehicle)}
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto -mt-3 max-w-md px-4 pb-10">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          {error ? (
            <div role="alert" className="flex items-start gap-3 text-sm text-rose-800">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p>{error}</p>
                {offline && <button type="button" onClick={() => { setError(''); setOffline(false); setAttempt((n) => n + 1); }} className="mt-3 h-10 rounded-md bg-slate-900 px-4 font-semibold text-white">Tentar de novo</button>}
              </div>
            </div>
          ) : !data ? (
            <div className="flex justify-center py-8"><LoaderCircle className="h-6 w-6 animate-spin text-slate-400" aria-label="Carregando" /></div>
          ) : step === 'menu' ? (
            <>
              {data.driver && <DriverCard driver={data.driver} />}
              {data.route && <RouteCard route={data.route} />}
              {data.safety && (
                <SafetyPanel
                  safety={data.safety}
                  onReport={(message) => {
                    setCategory('SEGURANCA');
                    setText(message);
                    go('suggest');
                  }}
                />
              )}
              <h2 className="text-lg font-bold">Como podemos ajudar?</h2>
              <p className="mt-1 text-sm text-slate-600">Sua opinião vai direto para a gestão da frota.</p>
              <button
                type="button"
                onClick={() => go('driver')}
                className="mt-4 flex w-full items-center gap-3 rounded-lg border border-slate-200 p-4 text-left transition-colors hover:border-emerald-600 hover:bg-emerald-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-800"><Star className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Como estou dirigindo?</span>
                  <span className="block text-sm text-slate-600">Avalie a direção do motorista deste veículo.</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go('suggest')}
                className="mt-3 flex w-full items-center gap-3 rounded-lg border border-slate-200 p-4 text-left transition-colors hover:border-emerald-600 hover:bg-emerald-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-800"><Lightbulb className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Sugestão de melhoria</span>
                  <span className="block text-sm text-slate-600">Proponha uma melhoria e acompanhe a resposta da empresa.</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              </button>
              {mine.length > 0 && (
                <div className="mt-5">
                  <h3 className="text-sm font-semibold text-slate-700">Suas sugestões enviadas deste celular</h3>
                  <ul className="mt-2 divide-y rounded-lg border">
                    {mine.map((m) => (
                      <li key={m.followToken}>
                        <Link href={`/s/${m.followToken}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-slate-50">
                          <span><span className="font-mono font-semibold">{m.protocol}</span> <span className="text-slate-600">· {new Date(m.at).toLocaleDateString('pt-BR')}</span></span>
                          <span className="text-emerald-800">Acompanhar</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : step === 'suggest' ? (
            <form onSubmit={sendSuggestion}>
              {back('menu')}
              <h2 className="text-lg font-bold">Sugestão de melhoria</h2>
              <p className="mt-1 text-sm text-slate-600">A sugestão vai para a gestão do contrato deste veículo. Você recebe um protocolo para acompanhar.</p>
              <fieldset className="mt-4">
                <legend className="text-sm font-semibold">Assunto</legend>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {CATEGORIES.map(([key, label]) => (
                    <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${category === key ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-900' : 'border-slate-200'}`}>
                      <input type="radio" name="category" value={key} className="h-4 w-4 accent-brand-700" checked={category === key} onChange={() => setCategory(key)} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="mt-4">
                <label htmlFor="suggestion" className="text-sm font-semibold">Sua sugestão</label>
                <textarea id="suggestion" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={5} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30" />
                <p className="mt-1 text-right text-xs text-slate-600">{text.length}/1000</p>
              </div>
              <div className="mt-2">
                <label htmlFor="suggestion-contact" className="text-sm font-semibold">Seu contato <span className="font-normal text-slate-500">(opcional)</span></label>
                <input id="suggestion-contact" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30" />
              </div>
              {sendError && <p role="alert" className="mt-3 text-sm text-rose-700">{sendError}</p>}
              <button type="submit" disabled={sending} className="mt-5 w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60">
                {sending ? 'Enviando...' : 'Enviar sugestão'}
              </button>
              <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                A sugestão é anônima. O contato é opcional e usado apenas para falar com você sobre ela.
              </p>
            </form>
          ) : step === 'suggested' && created ? (
            <div className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-brand-600" aria-hidden="true" />
              <h2 className="mt-3 text-lg font-bold">Sugestão enviada!</h2>
              <p className="mt-1 text-sm text-slate-600">Guarde o seu protocolo:</p>
              <p className="mt-2 font-mono text-2xl font-bold tracking-wider">{created.protocol}</p>
              <Link href={`/s/${created.followToken}`} className="mt-4 inline-block w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800">
                Acompanhar a sugestão
              </Link>
              <button type="button" onClick={goHome} className="mt-3 w-full rounded-lg border border-slate-300 px-4 py-3 font-semibold text-slate-800 hover:bg-slate-50">
                Voltar ao início
              </button>
              <p className="mt-3 text-xs text-slate-600">O link fica salvo neste celular: é só ler o QR Code de novo. Quando a empresa resolver, você pode dar uma nota para a solução.</p>
            </div>
          ) : step === 'driver' ? (
            <>
              {back('menu')}
              <h2 className="text-lg font-bold">Quem está dirigindo?</h2>
              {data.current ? (
                <>
                  <p className="mt-1 text-sm text-slate-600">Pela inspeção de hoje, o motorista deste veículo é:</p>
                  <div className="mt-3 rounded-lg border-2 border-emerald-600 bg-emerald-50 p-4">
                    <p className="flex items-center text-lg font-bold"><UserRound className="mr-2 h-5 w-5 text-brand-700" aria-hidden="true" /> {data.current.driverName}</p>
                    <p className="mt-0.5 text-sm text-slate-700">{vehicleLine(data.current)}</p>
                    {data.current.completedAt && <p className="text-xs text-slate-600">Inspeção feita às {time(data.current.completedAt)}</p>}
                  </div>
                  <button type="button" onClick={() => chooseDriver(data.current)} className="mt-3 w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800">
                    É este motorista
                  </button>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-600">Ainda não há inspeção deste veículo hoje.{data.others.length ? ' Escolha o motorista na lista:' : ''}</p>
              )}
              {data.others.length > 0 && (
                <div className="mt-5">
                  {data.current && <h3 className="text-sm font-semibold text-slate-700">É outro motorista? Escolha:</h3>}
                  <ul className="mt-2 divide-y rounded-lg border">
                    {data.others.map((o) => (
                      <li key={o.checklistId}>
                        <button type="button" onClick={() => chooseDriver(o)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-slate-50">
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{o.driverName}</span>
                            <span className="block text-xs text-slate-600">{vehicleLine(o)}{o.completedAt ? ` · inspeção às ${time(o.completedAt)}` : ''}</span>
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" onClick={() => chooseDriver(null)} className="mt-4 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Não sei quem é o motorista
              </button>
            </>
          ) : step === 'rate' ? (
            <form onSubmit={send}>
              {back('driver')}
              <h2 className="text-lg font-bold">Como está a direção?</h2>
              <p className="mt-1 text-sm text-slate-600">{driver ? `${driver.driverName} · ${vehicleLine(driver)}` : `Motorista não identificado · ${vehicleLine(data.vehicle)}`}</p>

              <fieldset className="mt-4">
                <legend className="text-sm font-semibold">Sua nota</legend>
                <div role="radiogroup" aria-label="Nota de 1 a 5 estrelas" className="mt-2 flex justify-between gap-1">
                  {RATINGS.map((label, i) => {
                    const value = i + 1;
                    const on = value <= rating;
                    return (
                      <button
                        key={label}
                        type="button"
                        role="radio"
                        aria-checked={rating === value}
                        aria-label={`${value} ${value === 1 ? 'estrela' : 'estrelas'}: ${label}`}
                        onClick={() => setRating(value)}
                        className="flex flex-1 flex-col items-center rounded-lg py-2 hover:bg-amber-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700"
                      >
                        <Star className={`h-9 w-9 ${on ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" />
                        <span className={`mt-1 text-xs ${rating === value ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {(() => {
                const groups = data.tagGroups ?? { positive: [], attention: Object.keys(data.tags) };
                const positive = (
                  <fieldset key="positive" className="mt-5">
                    <legend className="flex items-center gap-1.5 text-sm font-semibold text-brand-900">
                      <ThumbsUp className="h-4 w-4" aria-hidden="true" /> O que foi bom? <span className="font-normal text-slate-500">(opcional)</span>
                    </legend>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {groups.positive.map((key) => {
                        const checked = tags.includes(key);
                        return (
                          <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${checked ? 'border-emerald-500 bg-emerald-50 font-medium text-emerald-900' : 'border-slate-200'}`}>
                            <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={checked} onChange={() => setTags(toggleTag(tags, key))} />
                            {data.tags[key] ?? key}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
                const attention = (
                  <fieldset key="attention" className="mt-5">
                    <legend className="flex items-center gap-1.5 text-sm font-semibold text-rose-900">
                      <TriangleAlert className="h-4 w-4" aria-hidden="true" /> Algo errado? <span className="font-normal text-slate-500">(marque só se aconteceu)</span>
                    </legend>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {groups.attention.map((key) => {
                        const checked = tags.includes(key);
                        return (
                          <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${checked ? 'border-rose-300 bg-rose-50 font-medium text-rose-900' : 'border-slate-200'}`}>
                            <input type="checkbox" className="h-4 w-4 accent-rose-700" checked={checked} onChange={() => setTags(toggleTag(tags, key))} />
                            {data.tags[key] ?? key}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
                // Nota boa (ou ainda sem nota): elogios primeiro. Nota 1 ou 2: o que deu errado primeiro.
                const first = rating > 0 && rating <= 2 ? [attention, positive] : [positive, attention];
                return groups.positive.length ? first : attention;
              })()}

              <div className="mt-5">
                <label htmlFor="comment" className="text-sm font-semibold">Comentário <span className="font-normal text-slate-500">(opcional)</span></label>
                <textarea id="comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30" />
              </div>
              <div className="mt-3">
                <label htmlFor="contact" className="text-sm font-semibold">Seu contato <span className="font-normal text-slate-500">(opcional, para retorno)</span></label>
                <input id="contact" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30" />
              </div>

              {sendError && <p role="alert" className="mt-3 text-sm text-rose-700">{sendError}</p>}
              <button type="submit" disabled={sending} className="mt-5 w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60">
                {sending ? 'Enviando...' : 'Enviar avaliação'}
              </button>
              <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                A avaliação é anônima e vai só para a gestão da frota. O contato é opcional e usado apenas para responder você.
              </p>
            </form>
          ) : (
            <div className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-brand-600" aria-hidden="true" />
              <h2 className="mt-3 text-lg font-bold">Obrigado pela avaliação!</h2>
              <p className="mt-1 text-sm text-slate-600">Ela foi enviada para a gestão da frota{serious ? ', que vai tratar o caso' : ''}.</p>
              <button type="button" onClick={goHome} className="mt-4 w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800">
                Voltar ao início
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
