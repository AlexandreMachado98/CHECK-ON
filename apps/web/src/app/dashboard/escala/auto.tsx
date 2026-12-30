'use client';

import { useMemo, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { notify } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { legalRiskOf, useLegalRisk, type LegalIssue, type LegalRule } from './legal';
import { selectClass } from './extra-shifts';
import type { WorkScale } from './sheet';

/** [shift]: a jornada mais usada da pessoa no mês. */
interface Person { id: string; name: string; workScale?: string | null; isRelief?: boolean; scheduled: boolean; shift?: { start: string; end: string } | null }
interface Front { id: string; name: string; unitId: string }
/** Cada pessoa fixa: frente, escala, horário e almoço (cada horário vira um posto; na folga, o folguista cobre). */
type Member = { frontId: string; scale: string; start: string; end: string; breakStart: string; breakEnd: string };
type Cell = { shiftKey: string | null; letter?: string | null; front?: string | null; start: string; end: string; breakStart?: string | null; breakEnd?: string | null; locked: boolean };
type Preview = {
  saved: boolean;
  written?: number;
  from: string;
  to: string;
  days: string[];
  shifts: { key: string; letter: string; front: string; frontIndex: number; start: string; end: string; need: number }[];
  fronts: { id: string; name: string }[];
  rows: { id: string; name: string; relief: boolean; shiftKey: string | null; front: string | null; scale: string | null; workDays: number; sundaysOff: number; sundayDebt?: number; firstSundayOff?: boolean | null; cells: Record<string, Cell> }[];
  coverage: Record<string, Record<string, number>>;
  gaps: { day: string; shiftKey: string; missing: number; front: string; letter: string }[];
  critical: boolean;
  extraReliefNeeded: number | null;
  issues: { id: string; name: string; errors: LegalIssue[] }[];
  rules: LegalRule[];
};

const STEPS = ['Frentes', 'Equipe', 'Folguista', 'Prévia'];
const WEEKDAY = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DEFAULT_HOURS = { start: '07:00', end: '16:00' };

/** Escalas com 2 folgas ou mais (4x2, 5x2, 6x2, 4x3...). */
const twoOrMoreOff = (code: string) => {
  const m = /^(\d)X(\d)$/.exec(code);
  return !!m && Number(m[2]) >= 2;
};
const hoursOf = (s: { start: string; end: string }) => {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = toMin(s.end) - toMin(s.start);
  if (diff <= 0) diff += 1440;
  return diff / 60;
};
const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Escala automática em 4 passos: frentes, equipe (escala, horário e almoço de cada motorista), folguistas e prévia.
 * Não há turnos para cadastrar: cada horário das pessoas vira um posto da frente e, na folga de alguém, o folguista
 * cobre aquele horário (circulando entre as frentes). Nada é gravado antes de confirmar.
 */
export function AutoDialog({ month, monthLabel, people, scales, fronts = [], units = [], onClose, onSaved }: { month: string; monthLabel: string; people: Person[]; scales: WorkScale[]; fronts?: Front[]; units?: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [step, setStep] = useState(0);
  // Frentes da escala: o folguista circula entre elas, cobrindo a folga de quem estiver de folga no dia.
  const [frontIds, setFrontIds] = useState<string[]>([]);
  const [frontMembers, setFrontMembers] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [keepManual, setKeepManual] = useState(false);
  const usable = useMemo(() => scales.filter((s) => twoOrMoreOff(s.code)), [scales]);
  const defaultScale = usable.find((s) => s.code === '5X2')?.code ?? usable[0]?.code ?? '5X2';
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [withRelief, setWithRelief] = useState(true);
  const [reliefIds, setReliefIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const legal = useLegalRisk();

  // Quem trabalhou na frente (últimos 60 dias) aparece primeiro.
  const ordered = useMemo(() => {
    const inFront = new Set(frontMembers);
    return [...people.filter((p) => inFront.has(p.id)), ...people.filter((p) => !inFront.has(p.id))];
  }, [people, frontMembers]);

  /** Pessoa nova na equipe: já vem com a escala do cadastro e o horário que ela costuma fazer. */
  function newMember(id: string, frontId: string): Member {
    const p = people.find((x) => x.id === id);
    const scale = p?.workScale && twoOrMoreOff(p.workScale) ? p.workScale : defaultScale;
    const hours = p?.shift ?? DEFAULT_HOURS;
    return { frontId, scale, start: hours.start, end: hours.end, breakStart: '', breakEnd: '' };
  }

  async function toggleFront(id: string, on: boolean) {
    if (!on) {
      setFrontIds((all) => all.filter((x) => x !== id));
      // Quem estava nesta frente sai da equipe (os folguistas continuam).
      setMembers((all) => Object.fromEntries(Object.entries(all).filter(([, m]) => m.frontId !== id)));
      return;
    }
    setFrontIds((all) => [...all, id]);
    try {
      const ids = (await api.get<{ driverIds: string[] }>('/assignments/front-members', { params: { workFrontId: id, month } })).data.driverIds;
      setFrontMembers((all) => [...new Set([...all, ...ids])]);
      // Já marca quem é da frente (não folguista); os folguistas vão para o passo 3.
      const fixed = ids.filter((x) => people.some((p) => p.id === x && !p.isRelief));
      setMembers((all) => {
        const next = { ...all };
        for (const x of fixed) if (!next[x]) next[x] = newMember(x, id);
        return next;
      });
      setReliefIds((all) => [...new Set([...all, ...ids.filter((x) => people.some((p) => p.id === x && p.isRelief))])]);
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível buscar quem trabalha nesta frente.'));
    }
  }

  function toggleMember(id: string, on: boolean) {
    setReliefIds((r) => r.filter((x) => x !== id));
    setMembers((all) => {
      const next = { ...all };
      if (!on) delete next[id];
      else next[id] = newMember(id, frontIds[0]);
      return next;
    });
  }

  function setMember(id: string, patch: Partial<Member>) {
    setMembers((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  }

  /** Aplica a escala ou o horário de uma pessoa a toda a equipe (atalho). */
  function applyToAll(patch: Partial<Member>) {
    setMembers((all) => Object.fromEntries(Object.entries(all).map(([id, m]) => [id, { ...m, ...patch }])));
  }

  function body(extra: Record<string, unknown> = {}) {
    return {
      month,
      workFrontIds: frontIds,
      ...(from ? { from } : {}),
      keepManual,
      members: Object.entries(members).map(([driverId, m]) => ({
        driverId,
        workFrontId: m.frontId,
        scale: m.scale,
        start: m.start,
        end: m.end,
        ...(m.breakStart && m.breakEnd ? { breakStart: m.breakStart, breakEnd: m.breakEnd } : {}),
      })),
      reliefIds: withRelief ? reliefIds : [],
      ...extra,
    };
  }

  /** O que impede de avançar no passo atual (ou vazio). */
  function problem(): string {
    if (step === 0 && !frontIds.length) return 'Escolha pelo menos uma frente de trabalho.';
    if (step === 1) {
      const list = Object.entries(members);
      if (!list.length) return 'Coloque pelo menos uma pessoa na equipe.';
      const name = (id: string) => people.find((p) => p.id === id)?.name ?? 'alguém';
      const noHours = list.find(([, m]) => !m.start || !m.end);
      if (noHours) return `Informe o horário de ${name(noHours[0])}.`;
      const halfLunch = list.find(([, m]) => !!m.breakStart !== !!m.breakEnd);
      if (halfLunch) return `Almoço de ${name(halfLunch[0])}: informe o início e o fim (ou deixe os dois vazios).`;
    }
    if (step === 2 && withRelief && !reliefIds.length) return 'Escolha o folguista (ou marque que não vai ter).';
    return '';
  }

  async function next() {
    const why = problem();
    if (why) return setError(why);
    setError('');
    if (step === 2) return loadPreview();
    setStep(step + 1);
  }

  async function loadPreview() {
    setBusy(true);
    try {
      setPreview((await api.post<Preview>('/assignments/plan', body())).data);
      setStep(3);
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível montar a prévia.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      let r: Preview;
      try {
        r = (await api.post<Preview>('/assignments/plan', body({ confirm: true }))).data;
      } catch (err) {
        const risk = legalRiskOf(err);
        if (!risk) throw err;
        const note = await legal.ask(risk, 'a equipe');
        if (!note) return;
        r = (await api.post<Preview>('/assignments/plan', body({ confirm: true, acceptRisk: true, riskNote: note }))).data;
      }
      notify(`Escala de ${monthLabel} gravada: ${r.written ?? 0} dias de trabalho para ${r.rows.length} pessoas${!withRelief || !reliefIds.length ? ' (sem folguista: nas folgas, o horário fica sem ninguém).' : r.gaps.length ? `. Atenção: ${r.gaps.length} horários ficaram descobertos.` : ', sem horário descoberto.'}`, r.gaps.length && withRelief && reliefIds.length ? 'info' : 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível gravar a escala.'));
    } finally {
      setBusy(false);
    }
  }

  const free = ordered.filter((p) => !members[p.id]);
  const frontName = frontIds.map((id) => fronts.find((f) => f.id === id)?.name).filter(Boolean).join(', ');
  const team = ordered.filter((p) => members[p.id]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Escala automática de {monthLabel}</DialogTitle>
          <DialogDescription>Todos os dias contam (fim de semana e feriado são dias comuns). Cadastre a escala e o horário de cada motorista: o sistema distribui as folgas e põe o folguista no lugar de quem folga. Nada é gravado antes da prévia.</DialogDescription>
        </DialogHeader>

        <ol className="flex flex-wrap gap-1.5 text-xs">
          {STEPS.map((s, i) => (
            <li key={s} className={`rounded-full px-2.5 py-1 font-semibold ${i === step ? 'bg-brand-600 text-white' : i < step ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>{i + 1}. {s}</li>
          ))}
        </ol>

        <div className="max-h-[62vh] min-h-[16rem] overflow-y-auto pr-1">
          {step === 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700">Frentes de trabalho ({frontIds.length})</p>
                <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
                  {fronts.map((f) => (
                    <label key={f.id} className="flex items-center gap-2 px-2 py-1.5 text-sm text-slate-800">
                      <input type="checkbox" checked={frontIds.includes(f.id)} onChange={(e) => void toggleFront(f.id, e.target.checked)} />
                      <span>{f.name}{units.length > 1 ? <span className="text-xs text-slate-500"> · {units.find((u) => u.id === f.unitId)?.name ?? ''}</span> : null}</span>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-slate-500">Marque todas as frentes que os folguistas atendem: eles circulam entre elas, cobrindo a folga de quem estiver de folga no dia. Dias que a equipe tem em outras frentes não mudam.</p>
              </div>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="plan-from" className="text-xs">Montar a partir do dia (opcional)</Label>
                  <Input id="plan-from" type="date" value={from} min={`${month}-01`} max={`${month}-31`} onChange={(e) => setFrom(e.target.value)} />
                  <p className="text-xs text-slate-500">Vazio: a partir de hoje (ou do dia 1, se o mês ainda não começou). Dias que já passaram não mudam.</p>
                </div>
                <label className="flex items-start gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={keepManual} onChange={(e) => setKeepManual(e.target.checked)} className="mt-1" />
                  <span>Manter os dias que ajustei à mão<span className="block text-xs text-slate-500">Desmarcado (recomendado): a equipe escolhida é refeita do zero a partir do dia, sem sobrar a bagunça anterior. Marcado: mantém os dias que você editou um a um depois desta atualização.</span></span>
                </label>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="min-w-0 space-y-2">
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[44rem] text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-2 py-2 text-left">Motorista</th>
                        {frontIds.length > 1 && <th className="px-2 py-2 text-left">Frente</th>}
                        <th className="px-2 py-2 text-left">Escala</th>
                        <th className="px-2 py-2 text-left">Horário e almoço</th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {team.length === 0 && <tr><td colSpan={5} className="p-3 text-sm text-slate-500">Ninguém na equipe ainda: adicione à direita.</td></tr>}
                      {team.map((p) => {
                        const m = members[p.id];
                        const work = hoursOf(m) - (m.breakStart && m.breakEnd ? hoursOf({ start: m.breakStart, end: m.breakEnd }) : 0);
                        return (
                          <tr key={p.id} className="border-t align-top">
                            <td className="min-w-[11rem] px-2 py-1.5">
                              <span className="block font-medium text-slate-800">{p.name}</span>
                              {p.workScale && p.workScale !== m.scale && <span className="block text-[11px] text-amber-700">Cadastro: {p.workScale.replace('X', 'x')} (passa a {m.scale.replace('X', 'x')})</span>}
                            </td>
                            {frontIds.length > 1 && (
                              <td className="px-2 py-1.5">
                                <select aria-label={`Frente de ${p.name}`} className={`${selectClass} h-8 min-w-[11rem]`} value={m.frontId} onChange={(e) => setMember(p.id, { frontId: e.target.value })}>
                                  {frontIds.map((f) => <option key={f} value={f}>{fronts.find((x) => x.id === f)?.name}</option>)}
                                </select>
                              </td>
                            )}
                            <td className="px-2 py-1.5">
                              <select aria-label={`Escala de ${p.name}`} className={`${selectClass} h-8 min-w-[5.5rem]`} value={m.scale} onChange={(e) => setMember(p.id, { scale: e.target.value })}>
                                {usable.map((x) => <option key={x.code} value={x.code}>{x.code.replace('X', 'x')}</option>)}
                              </select>
                            </td>
                            <td className="px-2 py-1.5">
                              <span className="flex items-center gap-1 whitespace-nowrap">
                                <span className="w-12 shrink-0 text-[11px] text-slate-500">Jornada</span>
                                <Input type="time" aria-label={`Início da jornada de ${p.name}`} value={m.start} onChange={(e) => setMember(p.id, { start: e.target.value })} className="h-8 w-28 shrink-0 px-1.5 text-xs" />
                                <span className="text-xs text-slate-400">–</span>
                                <Input type="time" aria-label={`Fim da jornada de ${p.name}`} value={m.end} onChange={(e) => setMember(p.id, { end: e.target.value })} className="h-8 w-28 shrink-0 px-1.5 text-xs" />
                              </span>
                              <span className="mt-1 flex items-center gap-1 whitespace-nowrap">
                                <span className="w-12 shrink-0 text-[11px] text-slate-500">Almoço</span>
                                <Input type="time" aria-label={`Início do almoço de ${p.name}`} value={m.breakStart} onChange={(e) => setMember(p.id, { breakStart: e.target.value })} className="h-8 w-28 shrink-0 px-1.5 text-xs" />
                                <span className="text-xs text-slate-400">–</span>
                                <Input type="time" aria-label={`Fim do almoço de ${p.name}`} value={m.breakEnd} onChange={(e) => setMember(p.id, { breakEnd: e.target.value })} className="h-8 w-28 shrink-0 px-1.5 text-xs" />
                              </span>
                              {m.start && m.end && <span className="mt-0.5 block text-[11px] text-slate-500">{Math.round(work * 10) / 10} h de trabalho{!m.breakStart && hoursOf(m) > 6 ? ' (sem almoço informado: desconta 1 h)' : ''}</span>}
                            </td>
                            <td className="whitespace-nowrap px-2 py-1.5 text-right">
                              <button type="button" className="block w-full py-1 text-right text-xs font-semibold text-brand-700 hover:underline" title="Usar esta escala e este horário para todos" onClick={() => applyToAll({ scale: m.scale, start: m.start, end: m.end, breakStart: m.breakStart, breakEnd: m.breakEnd })}>Copiar p/ todos</button>
                              <button type="button" className="block w-full py-1 text-right text-xs font-semibold text-rose-700 hover:underline" onClick={() => toggleMember(p.id, false)}>Tirar</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-slate-500">Cada motorista fixo é um posto no horário dele. Nos dias de folga, o folguista cobre aquele horário naquela frente. Escalas sempre com 2 folgas ou mais.</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700">Adicionar à equipe</p>
                <div className="grid max-h-60 gap-1 overflow-y-auto rounded-lg border p-1 sm:grid-cols-2 lg:grid-cols-3">
                  {free.map((p) => (
                    <button key={p.id} type="button" className="block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => toggleMember(p.id, true)}>
                      + {p.name}
                      <span className="block text-[11px] text-slate-500">{[frontMembers.includes(p.id) ? 'desta frente' : null, p.isRelief ? 'folguista' : null, p.workScale].filter(Boolean).join(' · ')}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-4 md:grid-cols-2">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">Vai ter folguista?</legend>
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="relief" checked={withRelief} onChange={() => setWithRelief(true)} className="mt-1" /><span>Sim<span className="block text-xs text-slate-500">O folguista cobre o horário de quem estiver de folga, em qualquer das frentes escolhidas, sempre dentro da lei (2 folgas por semana, até 6 dias seguidos, 11 h entre jornadas).</span></span></label>
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="relief" checked={!withRelief} onChange={() => setWithRelief(false)} className="mt-1" /><span>Não<span className="block text-xs text-slate-500">As folgas ficam descobertas: a prévia mostra cada furo.</span></span></label>
              </fieldset>
              {withRelief && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700">Folguistas ({reliefIds.length})</p>
                  <div className="max-h-80 divide-y overflow-y-auto rounded-lg border">
                    {ordered.filter((p) => !members[p.id]).map((p) => (
                      <label key={p.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                        <input type="checkbox" checked={reliefIds.includes(p.id)} onChange={(e) => setReliefIds((all) => (e.target.checked ? [...all, p.id] : all.filter((x) => x !== p.id)))} />
                        <span>{p.name}<span className="block text-[11px] text-slate-500">{[p.isRelief ? 'folguista' : null, frontMembers.includes(p.id) ? 'desta frente' : null, p.workScale].filter(Boolean).join(' · ')}</span></span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">Só aparece quem não está na equipe fixa. Se o folguista tiver escala cadastrada (ex.: 4x2), ele segue o ritmo dela.</p>
                </div>
              )}
            </div>
          )}

          {step === 3 && preview && <PreviewView preview={preview} frontName={frontName} noRelief={!withRelief || !reliefIds.length} />}
        </div>

        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={step === 0 ? onClose : () => { setError(''); setStep(step - 1); }} disabled={busy}>{step === 0 ? 'Cancelar' : 'Voltar'}</Button>
          {step < 3 && <Button type="button" onClick={() => void next()} disabled={busy}>{busy ? 'Montando…' : step === 2 ? 'Ver prévia' : 'Continuar'}</Button>}
          {step === 3 && <Button type="button" onClick={() => void confirm()} disabled={busy}>{busy ? 'Gravando…' : preview?.critical && withRelief && reliefIds.length ? 'Gravar mesmo com furos' : 'Confirmar e gravar'}</Button>}
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

/** Prévia: alertas, cobertura de cada turno por dia e a grade pessoa × dia. */
function PreviewView({ preview: p, frontName, noRelief = false }: { preview: Preview; frontName: string; noRelief?: boolean }) {
  const gapsByDay = new Map<string, number>();
  for (const g of p.gaps) gapsByDay.set(g.day, (gapsByDay.get(g.day) ?? 0) + g.missing);
  const missing = p.gaps.reduce((sum, g) => sum + g.missing, 0);
  const weekday = (d: string) => WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()];
  // Várias frentes: a célula mostra o turno e o número da frente (A1 = turno A da 1ª frente).
  const multi = p.fronts.length > 1;
  const frontTag = (name?: string | null) => {
    const i = p.fronts.findIndex((f) => f.name === name);
    return i >= 0 ? String(i + 1) : '';
  };
  // Cada horário ganha uma letra curta para caber na grade (A = 06:00–14:00...).
  const hours = [...new Set(p.shifts.map((s) => `${s.start}–${s.end}`))];
  const code = (start?: string | null, end?: string | null) => {
    const i = hours.indexOf(`${start}–${end}`);
    return i >= 0 ? String.fromCharCode(65 + i) : '•';
  };
  return (
    <div className="space-y-3">
      {p.critical && noRelief ? (
        // Sem folguista por escolha: as folgas ficam sem cobertura, o que é esperado (não é erro).
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <p className="font-semibold">Escala sem folguista: nos dias de folga de cada motorista o horário dele fica sem ninguém ({missing} {missing === 1 ? 'vez' : 'vezes'} no período, em {gapsByDay.size} dia{gapsByDay.size === 1 ? '' : 's'}).</p>
          <p>As folgas estão espalhadas e dentro da lei.{p.extraReliefNeeded ? ` Para cobrir todas, seriam necessários ${p.extraReliefNeeded} folguista${p.extraReliefNeeded === 1 ? '' : 's'}.` : ''}</p>
        </div>
      ) : p.critical ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
          <p className="font-semibold">Situação crítica: {missing} horário{missing === 1 ? '' : 's'} descoberto{missing === 1 ? '' : 's'} em {gapsByDay.size} dia{gapsByDay.size === 1 ? '' : 's'}.</p>
          <p>{p.extraReliefNeeded ? `Precisa de mais ${p.extraReliefNeeded} folguista${p.extraReliefNeeded === 1 ? '' : 's'} para não ter furo.` : 'Nem 10 folguistas a mais resolvem: aumente a equipe fixa ou reveja os horários.'}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Todos os horários cobertos todos os dias, de {dayLabel(p.from)} a {dayLabel(p.to)}{frontName ? ` · ${frontName}` : ''}.</div>
      )}
      {p.issues.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Pontos da lei para conferir</p>
          <ul className="list-disc pl-5">{p.issues.map((i) => <li key={i.id}>{i.name}: {[...new Set(i.errors.map((e) => e.message))].slice(0, 2).join(' · ')}{i.errors.length > 2 ? ` (e mais ${i.errors.length - 2})` : ''}</li>)}</ul>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border">
        <table className="text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="sticky left-0 bg-slate-50 px-2 py-1 text-left">Pessoa</th>
              {p.days.map((d) => <th key={d} className={`px-1 py-1 text-center font-medium ${weekday(d) === 'D' ? 'text-brand-700' : ''}`}>{d.slice(8)}<br />{weekday(d)}</th>)}
              <th className="px-2 py-1 text-left">Dias</th>
              <th className="px-2 py-1 text-left">Dom. folga</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="sticky left-0 whitespace-nowrap bg-white px-2 py-1 font-medium text-slate-800">{r.name}<span className="ml-1 text-[10px] text-slate-500">{r.relief ? 'folguista' : `${multi ? `${r.front} · ` : ''}${r.scale?.replace('X', 'x')}`}</span></td>
                {p.days.map((d) => {
                  const c = r.cells[d];
                  return <td key={d} className={`px-1 py-1 text-center ${c ? (r.relief ? 'bg-sky-100 text-sky-800' : 'bg-brand-50 text-brand-800') : 'text-slate-300'} ${c?.locked ? 'underline' : ''}`} title={c ? `${c.front ? `${c.front} · ` : ''}${c.start}–${c.end}${c.breakStart ? ` · almoço ${c.breakStart}–${c.breakEnd}` : ''}${c.locked ? ' (ajuste à mão)' : ''}` : 'Folga'}>{c ? `${code(c.start, c.end)}${multi && c.front ? frontTag(c.front) : ''}` : '–'}</td>;
                })}
                <td className="px-2 py-1">{r.workDays}</td>
                <td className="whitespace-nowrap px-2 py-1">
                  {r.sundaysOff}
                  {/* Quem vinha sem folga no domingo: quantos seguidos e se o primeiro domingo do mês ficou de folga. */}
                  {!!r.sundayDebt && r.sundayDebt >= 2 && (
                    <span className={`ml-1 rounded px-1 text-[10px] font-semibold ${r.firstSundayOff ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`} title={`Vinha de ${r.sundayDebt} domingos seguidos trabalhando`}>
                      {r.firstSundayOff ? `devia ${r.sundayDebt} · folga no 1º dom.` : `devia ${r.sundayDebt} · sem folga no 1º dom.`}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {p.shifts.map((s) => (
              <tr key={s.key} className="border-t bg-slate-50">
                <td className="sticky left-0 whitespace-nowrap bg-slate-50 px-2 py-1 font-semibold text-slate-600">{multi ? `${s.front} · ` : ''}{code(s.start, s.end)} {s.start}–{s.end} ({s.need}/dia)</td>
                {p.days.map((d) => {
                  const n = p.coverage[d]?.[s.key] ?? 0;
                  return <td key={d} className={`px-1 py-1 text-center font-semibold ${n < s.need ? 'bg-rose-100 text-rose-700' : n > s.need ? 'bg-amber-50 text-amber-700' : 'text-emerald-700'}`}>{n}</td>;
                })}
                <td colSpan={2} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Horários: {hours.map((h, i) => `${String.fromCharCode(65 + i)} = ${h}`).join(' · ')}{multi ? ` · Frentes: ${p.fronts.map((f, i) => `${i + 1} = ${f.name}`).join(' · ')}` : ''} · – = folga · azul = folguista · linha do horário: vermelho = {noRelief ? 'ninguém (folga)' : 'descoberto'}, amarelo = gente a mais. Nada foi gravado ainda.</p>
    </div>
  );
}
