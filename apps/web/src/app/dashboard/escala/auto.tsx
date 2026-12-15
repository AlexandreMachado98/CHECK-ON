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
type Shift = { key: string; start: string; end: string; need: number; breakStart?: string; breakEnd?: string };
type Member = { frontId: string; shiftKey: string; scale: string; start: string; end: string };
type Cell = { shiftKey: string | null; letter?: string | null; front?: string | null; start: string; end: string; breakStart?: string | null; breakEnd?: string | null; locked: boolean };
type Preview = {
  saved: boolean;
  written?: number;
  from: string;
  to: string;
  days: string[];
  shifts: (Shift & { letter: string; front: string; frontIndex: number })[];
  fronts: { id: string; name: string }[];
  rows: { id: string; name: string; relief: boolean; shiftKey: string | null; front: string | null; scale: string | null; workDays: number; sundaysOff: number; cells: Record<string, Cell> }[];
  coverage: Record<string, Record<string, number>>;
  gaps: { day: string; shiftKey: string; missing: number; front: string; letter: string }[];
  critical: boolean;
  extraReliefNeeded: number | null;
  issues: { id: string; name: string; errors: LegalIssue[] }[];
  rules: LegalRule[];
};

const KEYS = ['A', 'B', 'C', 'D'];
/** Turnos prontos (o usuário cadastra só os que a frente usa; não precisam somar 24 h). */
const PRESETS: { label: string; shifts: Omit<Shift, 'need'>[] }[] = [
  { label: '1 turno (07:00–16:00)', shifts: [{ key: 'A', start: '07:00', end: '16:00', breakStart: '11:00', breakEnd: '12:00' }] },
  { label: '3 turnos de 8 h', shifts: [{ key: 'A', start: '06:00', end: '14:00' }, { key: 'B', start: '14:00', end: '22:00' }, { key: 'C', start: '22:00', end: '06:00' }] },
  { label: '4 turnos de 6 h', shifts: [{ key: 'A', start: '06:00', end: '12:00' }, { key: 'B', start: '12:00', end: '18:00' }, { key: 'C', start: '18:00', end: '00:00' }, { key: 'D', start: '00:00', end: '06:00' }] },
  { label: '2 turnos de 12 h', shifts: [{ key: 'A', start: '06:00', end: '18:00' }, { key: 'B', start: '18:00', end: '06:00' }] },
];
const STEPS = ['Frente', 'Turnos', 'Escala', 'Equipe', 'Folguista', 'Prévia'];
const WEEKDAY = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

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
 * Escala automática em 6 passos (operação 24 horas): frente, turnos e quantas pessoas cada um precisa por dia,
 * escala, equipe (turno e horário de cada um), folguistas e prévia. O sistema distribui as folgas para não deixar
 * turno descoberto, põe os folguistas nas folgas e avisa quando falta folguista. Nada é gravado antes de confirmar.
 */
export function AutoDialog({ month, monthLabel, people, scales, fronts = [], units = [], onClose, onSaved }: { month: string; monthLabel: string; people: Person[]; scales: WorkScale[]; fronts?: Front[]; units?: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [step, setStep] = useState(0);
  // Frentes da escala: o folguista circula entre elas, cobrindo a folga de quem estiver de folga no dia.
  const [frontIds, setFrontIds] = useState<string[]>([]);
  const [frontMembers, setFrontMembers] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [keepManual, setKeepManual] = useState(false);
  const [shifts, setShifts] = useState<Shift[]>(PRESETS[1].shifts.map((s) => ({ ...s, need: 1 })));
  const usable = useMemo(() => scales.filter((s) => twoOrMoreOff(s.code)), [scales]);
  const [scale, setScale] = useState(usable.find((s) => s.code === '5X2')?.code ?? usable[0]?.code ?? '5X2');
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
  const shiftByKey = (key: string) => shifts.find((s) => s.key === key) ?? shifts[0];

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
      // Já marca quem é da frente (não folguista), espalhado pelos turnos; os folguistas vão para o passo 5.
      const fixed = ids.filter((x) => people.some((p) => p.id === x && !p.isRelief));
      setMembers((all) => {
        const next = { ...all };
        fixed.filter((x) => !next[x]).forEach((x, i) => {
          const sh = shifts[i % shifts.length];
          next[x] = { frontId: id, shiftKey: sh.key, scale, start: sh.start, end: sh.end };
        });
        return next;
      });
      setReliefIds((all) => [...new Set([...all, ...ids.filter((x) => people.some((p) => p.id === x && p.isRelief))])]);
    } catch (err) {
      notify(apiErrorMessage(err, 'Não foi possível buscar quem trabalha nesta frente.'));
    }
  }

  function applyPreset(i: number) {
    const need = shifts[0]?.need ?? 1;
    const next = PRESETS[i].shifts.map((s) => ({ ...s, need }));
    setShifts(next);
    // Quem estava num turno que sumiu vai para o primeiro; o horário acompanha o turno.
    setMembers((all) => Object.fromEntries(Object.entries(all).map(([id, m]) => {
      const s = next.find((x) => x.key === m.shiftKey) ?? next[0];
      return [id, { ...m, shiftKey: s.key, start: s.start, end: s.end }];
    })));
  }

  function setShift(key: string, patch: Partial<Shift>) {
    setShifts((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  function toggleMember(id: string, on: boolean) {
    setReliefIds((r) => r.filter((x) => x !== id));
    setMembers((all) => {
      const next = { ...all };
      if (!on) delete next[id];
      else {
        // Novo na equipe: vai para a frente e o turno com menos gente.
        const counts = frontIds.flatMap((f) => shifts.map((s) => ({ f, s, n: Object.values(all).filter((m) => m.frontId === f && m.shiftKey === s.key).length })));
        const pick = counts.sort((a, b) => a.n - b.n)[0];
        next[id] = { frontId: pick.f, shiftKey: pick.s.key, scale, start: pick.s.start, end: pick.s.end };
      }
      return next;
    });
  }

  function setMember(id: string, patch: Partial<Member>) {
    setMembers((all) => {
      const m = { ...all[id], ...patch };
      if (patch.shiftKey) {
        const s = shiftByKey(patch.shiftKey);
        m.start = s.start;
        m.end = s.end;
      }
      return { ...all, [id]: m };
    });
  }

  function body(extra: Record<string, unknown> = {}) {
    return {
      month,
      workFrontIds: frontIds,
      ...(from ? { from } : {}),
      keepManual,
      shifts: shifts.map((s) => ({ key: s.key, start: s.start, end: s.end, need: s.need, ...(s.breakStart && s.breakEnd ? { breakStart: s.breakStart, breakEnd: s.breakEnd } : {}) })),
      members: Object.entries(members).map(([driverId, m]) => {
        const s = shiftByKey(m.shiftKey);
        return { driverId, workFrontId: m.frontId, shiftKey: m.shiftKey, scale: m.scale, ...(m.start !== s.start || m.end !== s.end ? { start: m.start, end: m.end } : {}) };
      }),
      reliefIds: withRelief ? reliefIds : [],
      ...extra,
    };
  }

  /** O que impede de avançar no passo atual (ou vazio). */
  function problem(): string {
    if (step === 0 && !frontIds.length) return 'Escolha pelo menos uma frente de trabalho.';
    if (step === 1) {
      if (shifts.some((s) => !s.start || !s.end)) return 'Informe o início e o fim de cada turno.';
      if (shifts.some((s) => !(s.need >= 1))) return 'Cada turno precisa de pelo menos 1 pessoa.';
      const half = shifts.find((s) => !!s.breakStart !== !!s.breakEnd);
      if (half) return `Turno ${half.key}: informe o início e o fim do almoço (ou deixe os dois vazios).`;
    }
    if (step === 2 && !scale) return 'Escolha a escala.';
    if (step === 3) {
      if (!Object.keys(members).length) return 'Marque quem vai trabalhar na frente.';
      for (const f of frontIds) {
        const empty = shifts.find((s) => !Object.values(members).some((m) => m.frontId === f && m.shiftKey === s.key));
        if (empty) return `${fronts.find((x) => x.id === f)?.name ?? 'Frente'}: ninguém fixo no turno ${empty.key} (${empty.start}–${empty.end}). Coloque pelo menos uma pessoa nele; o folguista cobre só as folgas.`;
      }
    }
    if (step === 4 && withRelief && !reliefIds.length) return 'Escolha o folguista (ou marque que não vai ter).';
    return '';
  }

  async function next() {
    const why = problem();
    if (why) return setError(why);
    setError('');
    if (step === 4) return loadPreview();
    setStep(step + 1);
  }

  async function loadPreview() {
    setBusy(true);
    try {
      setPreview((await api.post<Preview>('/assignments/plan', body())).data);
      setStep(5);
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
      notify(`Escala de ${monthLabel} gravada: ${r.written ?? 0} turnos para ${r.rows.length} pessoas${r.gaps.length ? `. Atenção: ${r.gaps.length} turnos ficaram descobertos.` : ', sem turno descoberto.'}`, r.gaps.length ? 'info' : 'success');
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'Não foi possível gravar a escala.'));
    } finally {
      setBusy(false);
    }
  }

  const chosen = usable.find((x) => x.code === scale);
  const free = ordered.filter((p) => !members[p.id]);
  const frontName = frontIds.map((id) => fronts.find((f) => f.id === id)?.name).filter(Boolean).join(', ');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Escala automática de {monthLabel}</DialogTitle>
          <DialogDescription>Todos os dias contam (fim de semana e feriado são dias comuns). Responda passo a passo: nada é gravado antes da prévia.</DialogDescription>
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
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p, i) => <Button key={p.label} type="button" variant="outline" size="sm" onClick={() => applyPreset(i)}>{p.label}</Button>)}
              </div>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-left">Turno</th><th className="px-3 py-2 text-left">Início</th><th className="px-3 py-2 text-left">Fim</th><th className="px-3 py-2 text-left">Almoço</th><th className="px-3 py-2 text-left">Pessoas por dia</th><th className="px-3 py-2 text-left">Duração</th></tr></thead>
                  <tbody>
                    {shifts.map((s) => (
                      <tr key={s.key} className="border-t">
                        <td className="px-3 py-1.5 font-semibold">{s.key}</td>
                        <td className="px-3 py-1.5"><Input type="time" aria-label={`Início do turno ${s.key}`} value={s.start} onChange={(e) => setShift(s.key, { start: e.target.value })} className="h-8 w-28" /></td>
                        <td className="px-3 py-1.5"><Input type="time" aria-label={`Fim do turno ${s.key}`} value={s.end} onChange={(e) => setShift(s.key, { end: e.target.value })} className="h-8 w-28" /></td>
                        <td className="px-3 py-1.5">
                          <span className="flex items-center gap-1">
                            <Input type="time" aria-label={`Início do almoço do turno ${s.key}`} value={s.breakStart ?? ''} onChange={(e) => setShift(s.key, { breakStart: e.target.value })} className="h-8 w-28" />
                            <span className="text-xs text-slate-400">–</span>
                            <Input type="time" aria-label={`Fim do almoço do turno ${s.key}`} value={s.breakEnd ?? ''} onChange={(e) => setShift(s.key, { breakEnd: e.target.value })} className="h-8 w-28" />
                          </span>
                        </td>
                        <td className="px-3 py-1.5"><Input type="number" min={1} max={50} aria-label={`Pessoas por dia no turno ${s.key}`} value={s.need} onChange={(e) => setShift(s.key, { need: Number(e.target.value) })} className="h-8 w-20" /></td>
                        <td className="px-3 py-1.5 text-slate-600">{hoursOf(s)} h{s.breakStart && s.breakEnd ? ` (${hoursOf(s) - hoursOf({ start: s.breakStart, end: s.breakEnd })} h de trabalho)` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2">
                {shifts.length < 4 && <Button type="button" variant="outline" size="sm" onClick={() => setShifts((all) => [...all, { key: KEYS[all.length], start: all[all.length - 1].end, end: all[0].start, need: 1 }])}>Adicionar turno</Button>}
                {shifts.length > 1 && <Button type="button" variant="outline" size="sm" onClick={() => setShifts((all) => all.slice(0, -1))}>Tirar o último</Button>}
              </div>
              {(() => {
                const total = shifts.reduce((sum, s) => sum + hoursOf(s), 0);
                return <p className="text-xs text-slate-500">Os turnos cobrem {total} h por dia{total < 24 ? ' (fora deles a frente fica sem ninguém escalado; tudo bem se for assim)' : ''}. Cadastre só os turnos que a frente usa. Almoço vazio: o sistema desconta o mínimo da lei (1 h acima de 6 h). Turno acima de 10 h só vale com acordo coletivo (a prévia aponta).</p>;
              })()}
            </div>
          )}

          {step === 2 && (
            <div className="max-w-xl space-y-1.5">
              <Label htmlFor="plan-scale" className="text-xs">Escala da equipe (sempre 2 folgas ou mais)</Label>
              <select id="plan-scale" className={selectClass} value={scale} onChange={(e) => { setScale(e.target.value); setMembers((all) => Object.fromEntries(Object.entries(all).map(([id, m]) => [id, { ...m, scale: e.target.value }]))); }}>
                {usable.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
              </select>
              {chosen && <p className="text-xs text-slate-500">{chosen.note}</p>}
              <p className="text-xs text-slate-500">Vale para todos. No passo seguinte dá para mudar a escala de uma pessoa.</p>
            </div>
          )}

          {step === 3 && (
            <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
              <div className="divide-y rounded-lg border">
                {Object.keys(members).length === 0 && <p className="p-3 text-sm text-slate-500">Ninguém na equipe ainda: marque à direita.</p>}
                {ordered.filter((p) => members[p.id]).map((p) => {
                  const m = members[p.id];
                  return (
                    <div key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="min-w-[8rem] flex-1 truncate text-sm font-medium text-slate-800">
                        {p.name}
                        {p.workScale && p.workScale !== m.scale && <span className="block text-[11px] font-normal text-amber-700">Cadastro: {p.workScale.replace('X', 'x')} · aqui: {m.scale.replace('X', 'x')} (ao gravar, o cadastro passa a {m.scale.replace('X', 'x')})</span>}
                      </span>
                      {frontIds.length > 1 && (
                        <span className="w-44 shrink-0">
                          <select aria-label={`Frente de ${p.name}`} className={`${selectClass} h-8`} value={m.frontId} onChange={(e) => setMember(p.id, { frontId: e.target.value })}>
                            {frontIds.map((f) => <option key={f} value={f}>{fronts.find((x) => x.id === f)?.name}</option>)}
                          </select>
                        </span>
                      )}
                      <span className="w-44 shrink-0">
                        <select aria-label={`Turno de ${p.name}`} className={`${selectClass} h-8`} value={m.shiftKey} onChange={(e) => setMember(p.id, { shiftKey: e.target.value })}>
                          {shifts.map((s) => <option key={s.key} value={s.key}>{s.key} · {s.start}–{s.end}</option>)}
                        </select>
                      </span>
                      <span className="w-20 shrink-0">
                        <select aria-label={`Escala de ${p.name}`} className={`${selectClass} h-8`} value={m.scale} onChange={(e) => setMember(p.id, { scale: e.target.value })}>
                          {usable.map((x) => <option key={x.code} value={x.code}>{x.code.replace('X', 'x')}</option>)}
                        </select>
                      </span>
                      <Input type="time" aria-label={`Início da jornada de ${p.name}`} value={m.start} onChange={(e) => setMember(p.id, { start: e.target.value })} className="h-8 w-28 px-1.5 text-xs" />
                      <span className="text-xs text-slate-400">–</span>
                      <Input type="time" aria-label={`Fim da jornada de ${p.name}`} value={m.end} onChange={(e) => setMember(p.id, { end: e.target.value })} className="h-8 w-28 px-1.5 text-xs" />
                      <button type="button" className="text-xs font-semibold text-rose-700 hover:underline" onClick={() => toggleMember(p.id, false)}>Tirar</button>
                    </div>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700">Adicionar à equipe</p>
                <div className="max-h-80 divide-y overflow-y-auto rounded-lg border">
                  {free.map((p) => (
                    <button key={p.id} type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => toggleMember(p.id, true)}>
                      + {p.name}
                      <span className="block text-[11px] text-slate-500">{[frontMembers.includes(p.id) ? 'desta frente' : null, p.isRelief ? 'folguista' : null, p.workScale].filter(Boolean).join(' · ')}</span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-500">{frontIds.map((f) => `${frontIds.length > 1 ? `${fronts.find((x) => x.id === f)?.name}: ` : ''}${shifts.map((s) => `${s.key} ${Object.values(members).filter((m) => m.frontId === f && m.shiftKey === s.key).length}`).join(' · ')}`).join(' | ')}</p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="grid gap-4 md:grid-cols-2">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">Vai ter folguista?</legend>
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="relief" checked={withRelief} onChange={() => setWithRelief(true)} className="mt-1" /><span>Sim<span className="block text-xs text-slate-500">O folguista cobre o turno de quem estiver de folga, sempre dentro da lei (2 folgas por semana, até 6 dias seguidos, 11 h entre jornadas).</span></span></label>
                <label className="flex items-start gap-2 text-sm"><input type="radio" name="relief" checked={!withRelief} onChange={() => setWithRelief(false)} className="mt-1" /><span>Não<span className="block text-xs text-slate-500">As folgas ficam descobertas: a prévia mostra cada furo.</span></span></label>
              </fieldset>
              {withRelief && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700">Folguistas ({reliefIds.length})</p>
                  <div className="max-h-80 divide-y overflow-y-auto rounded-lg border">
                    {ordered.filter((p) => !members[p.id]).map((p) => (
                      <label key={p.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                        <input type="checkbox" checked={reliefIds.includes(p.id)} onChange={(e) => setReliefIds((all) => (e.target.checked ? [...all, p.id] : all.filter((x) => x !== p.id)))} />
                        <span>{p.name}<span className="block text-[11px] text-slate-500">{[p.isRelief ? 'folguista' : null, frontMembers.includes(p.id) ? 'desta frente' : null].filter(Boolean).join(' · ')}</span></span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">Só aparece quem não está na equipe fixa.</p>
                </div>
              )}
            </div>
          )}

          {step === 5 && preview && <PreviewView preview={preview} frontName={frontName} />}
        </div>

        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={step === 0 ? onClose : () => { setError(''); setStep(step - 1); }} disabled={busy}>{step === 0 ? 'Cancelar' : 'Voltar'}</Button>
          {step < 5 && <Button type="button" onClick={() => void next()} disabled={busy}>{busy ? 'Montando…' : step === 4 ? 'Ver prévia' : 'Continuar'}</Button>}
          {step === 5 && <Button type="button" onClick={() => void confirm()} disabled={busy}>{busy ? 'Gravando…' : preview?.critical ? 'Gravar mesmo com furos' : 'Confirmar e gravar'}</Button>}
        </DialogFooter>
      </DialogContent>
      {legal.dialog}
    </Dialog>
  );
}

/** Prévia: alertas, cobertura de cada turno por dia e a grade pessoa × dia. */
function PreviewView({ preview: p, frontName }: { preview: Preview; frontName: string }) {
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
  return (
    <div className="space-y-3">
      {p.critical ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
          <p className="font-semibold">Situação crítica: {missing} turno{missing === 1 ? '' : 's'} descoberto{missing === 1 ? '' : 's'} em {gapsByDay.size} dia{gapsByDay.size === 1 ? '' : 's'}.</p>
          <p>{p.extraReliefNeeded ? `Precisa de mais ${p.extraReliefNeeded} folguista${p.extraReliefNeeded === 1 ? '' : 's'} para não ter furo.` : 'Nem 10 folguistas a mais resolvem: aumente a equipe fixa ou reveja quantas pessoas cada turno precisa.'}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Todos os turnos cobertos todos os dias, de {dayLabel(p.from)} a {dayLabel(p.to)}{frontName ? ` · ${frontName}` : ''}.</div>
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
                <td className="sticky left-0 whitespace-nowrap bg-white px-2 py-1 font-medium text-slate-800">{r.name}<span className="ml-1 text-[10px] text-slate-500">{r.relief ? 'folguista' : `${multi ? `${r.front} · ` : ''}${r.shiftKey?.split('|')[1] ?? ''} · ${r.scale?.replace('X', 'x')}`}</span></td>
                {p.days.map((d) => {
                  const c = r.cells[d];
                  return <td key={d} className={`px-1 py-1 text-center ${c ? (r.relief ? 'bg-sky-100 text-sky-800' : 'bg-brand-50 text-brand-800') : 'text-slate-300'} ${c?.locked ? 'underline' : ''}`} title={c ? `${c.front ? `${c.front} · ` : ''}${c.start}–${c.end}${c.breakStart ? ` · almoço ${c.breakStart}–${c.breakEnd}` : ''}${c.locked ? ' (ajuste à mão)' : ''}` : 'Folga'}>{c ? `${c.letter ?? '•'}${multi && c.letter ? frontTag(c.front) : ''}` : '–'}</td>;
                })}
                <td className="px-2 py-1">{r.workDays}</td>
                <td className="px-2 py-1">{r.sundaysOff}</td>
              </tr>
            ))}
            {p.shifts.map((s) => (
              <tr key={s.key} className="border-t bg-slate-50">
                <td className="sticky left-0 whitespace-nowrap bg-slate-50 px-2 py-1 font-semibold text-slate-600">{multi ? `${s.front} · ` : ''}Turno {s.letter} ({s.need}/dia)</td>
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
      <p className="text-xs text-slate-500">{multi ? `Frentes: ${p.fronts.map((f, i) => `${i + 1} = ${f.name}`).join(' · ')} · ` : ''}Letra = turno do dia · – = folga · azul = folguista · linha do turno: vermelho = descoberto, amarelo = gente a mais. Nada foi gravado ainda.</p>
    </div>
  );
}
