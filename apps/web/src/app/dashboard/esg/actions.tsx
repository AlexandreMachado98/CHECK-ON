'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe, downloadCsv } from '@/lib/csv';
import { ACTION_STATUS, PRIORITIES, dayBr, type EsgTopic } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { AttachmentPicker } from './groups';
import { AiAnalysisButton } from '@/components/ai-analysis';

interface ActionPlan {
  id: string; topicId: string | null; description: string; objective: string | null; goal: string | null; indicator: string | null;
  owner: string | null; dueDate: string | null; status: string; evidence: string | null; evidenceUrls: string[]; completedAt: string | null;
  priority: string; opportunity: string | null; suggested: boolean;
  topic: { code: string; name: string } | null;
}

type Form = { id?: string; topicId: string; description: string; objective: string; goal: string; indicator: string; owner: string; dueDate: string; status: string; evidence: string; evidenceUrls: string[]; priority: string; opportunity: string };
const empty = (): Form => ({ topicId: '', description: '', objective: '', goal: '', indicator: '', owner: '', dueDate: '', status: 'PLANEJADO', evidence: '', evidenceUrls: [], priority: 'MEDIA', opportunity: '' });
const toForm = (a: ActionPlan): Form => ({ id: a.id, topicId: a.topicId ?? '', description: a.description, objective: a.objective ?? '', goal: a.goal ?? '', indicator: a.indicator ?? '', owner: a.owner ?? '', dueDate: a.dueDate?.slice(0, 10) ?? '', status: a.status, evidence: a.evidence ?? '', evidenceUrls: a.evidenceUrls, priority: a.priority, opportunity: a.opportunity ?? '' });

/** Planos de ação para os temas materiais: criar, editar, concluir com evidência e excluir. */
export function EsgActions({ year }: { year: number }) {
  const [plans, setPlans] = useState<ActionPlan[]>([]);
  const [topics, setTopics] = useState<EsgTopic[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'planos' | 'sugestoes' | 'descartadas'>('planos');

  const load = useCallback(() => Promise.all([api.get<ActionPlan[]>('/esg/actions', { params: { year } }), api.get<EsgTopic[]>('/esg/topics', { params: { year } })])
    .then(([a, t]) => { setPlans(a.data); setTopics(t.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os planos.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  async function save(form: Form) {
    if (form.status === 'CONCLUIDO' && !form.evidence.trim() && !form.evidenceUrls.length) { notify('Para concluir, registre a evidência da execução (texto ou anexo).'); return; }
    setSaving(true);
    const body = {
      topicId: form.topicId || null, description: form.description.trim(), objective: form.objective.trim() || null, goal: form.goal.trim() || null,
      indicator: form.indicator.trim() || null, owner: form.owner.trim() || null, dueDate: form.dueDate || null, status: form.status,
      evidence: form.evidence.trim() || null, evidenceUrls: form.evidenceUrls, priority: form.priority, opportunity: form.opportunity.trim() || null,
    };
    try {
      if (form.id) await api.patch(`/esg/actions/${form.id}`, body);
      else await api.post('/esg/actions', { ...body, referenceYear: year });
      notify('Plano salvo.', 'success');
      setEditing(null);
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar o plano.'));
    } finally {
      setSaving(false);
    }
  }

  async function fromPriorities() {
    try {
      const { data } = await api.post<{ created: number; skipped: number }>('/esg/actions/from-priorities', { referenceYear: year });
      notify(data.created ? `${data.created} sugestão(ões) geradas. Aprove as que fazem sentido ou descarte as demais.` : 'Nenhuma sugestão nova: cada situação do ano já tem sugestão ou plano.', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível gerar os planos.'));
    }
  }

  async function decide(a: ActionPlan, status: 'PLANEJADO' | 'DESCARTADO') {
    try {
      await api.patch(`/esg/actions/${a.id}`, { status });
      notify(status === 'PLANEJADO' ? 'Sugestão aprovada: virou plano.' : 'Sugestão descartada (não será sugerida de novo).', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível atualizar.'));
    }
  }

  async function approveAll(list: ActionPlan[]) {
    if (!(await confirmAction({ title: `Aprovar ${list.length} sugestão(ões)?`, message: 'Todas viram planos "Planejado". Depois defina responsável e prazo de cada um.', confirmLabel: 'Aprovar todas' }))) return;
    try {
      for (const a of list) await api.patch(`/esg/actions/${a.id}`, { status: 'PLANEJADO' });
      notify(`${list.length} sugestão(ões) aprovadas.`, 'success');
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível aprovar todas.'));
    }
    void load();
  }

  async function remove(a: ActionPlan) {
    if (!(await confirmAction({ title: 'Excluir este plano?', message: a.description, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/esg/actions/${a.id}`); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  function exportCsv() {
    downloadCsv(`planos-acao-esg-${year}.csv`, [
      ['Tema', 'Ação', 'Objetivo', 'Meta', 'Indicador', 'Responsável', 'Prazo', 'Situação', 'Evidência', 'Anexos', 'Concluído em'],
      ...plans.map((a) => [a.topic ? `${a.topic.code} ${a.topic.name}` : '', a.description, a.objective ?? '', a.goal ?? '', a.indicator ?? '', a.owner ?? '', dayBr(a.dueDate), ACTION_STATUS[a.status]?.label ?? a.status, a.evidence ?? '', String(a.evidenceUrls.length), a.completedAt ? dayBr(a.completedAt) : ''].map(csvSafe)),
    ]);
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  const today = new Date().toISOString().slice(0, 10);
  const pending = plans.filter((a) => a.status === 'SUGERIDO');
  const discarded = plans.filter((a) => a.status === 'DESCARTADO');
  const order = { ALTA: 0, MEDIA: 1, BAIXA: 2 } as Record<string, number>;
  const shown = plans.filter((a) => (filter === 'sugestoes' ? a.status === 'SUGERIDO' : filter === 'descartadas' ? a.status === 'DESCARTADO' : a.status !== 'SUGERIDO' && a.status !== 'DESCARTADO'))
    .sort((x, y) => (order[x.priority] ?? 1) - (order[y.priority] ?? 1));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Planos de ação — {year}</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void fromPriorities()}><Sparkles className="mr-1 h-4 w-4" />Gerar sugestões</Button>
          <AiAnalysisButton statusPath="/esg/analysis/status" what={`Materialidade ${year}`} run={() => api.post('/esg/analysis', { referenceYear: year })} onDone={() => { setFilter('sugestoes'); void load(); }} />
          {plans.length > 0 && <Button variant="outline" onClick={exportCsv}>Exportar planilha</Button>}
          <Button onClick={() => setEditing(empty())}><Plus className="mr-1 h-4 w-4" />Novo plano</Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-slate-500">O sistema sugere planos para cada situação dos temas (material nas duas dimensões, por impacto, financeira, abaixo do limite, dados insuficientes, fora da consulta) e para públicos sem resposta — ao encerrar um questionário, ao registrar a validação ou pelo botão &quot;Gerar sugestões&quot;. Sugestão só vira plano com a sua aprovação.</p>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {([['planos', `Planos (${plans.length - pending.length - discarded.length})`], ['sugestoes', `Sugestões (${pending.length})`], ['descartadas', `Descartadas (${discarded.length})`]] as const).map(([k, l]) => (
            <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>{l}</Button>
          ))}
          {filter === 'sugestoes' && pending.length > 1 && <Button size="sm" variant="outline" className="ml-auto" onClick={() => void approveAll(pending)}>Aprovar todas</Button>}
        </div>
        {!shown.length && <p className="text-sm text-slate-500">{filter === 'sugestoes' ? 'Nenhuma sugestão aguardando aprovação.' : filter === 'descartadas' ? 'Nenhuma sugestão descartada.' : `Nenhum plano em ${year}. Aprove sugestões ou crie um plano.`}</p>}
        <ul className="divide-y text-sm">
          {shown.map((a) => {
            const late = a.status !== 'CONCLUIDO' && a.dueDate && a.dueDate.slice(0, 10) < today;
            return (
              <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-slate-900">{a.description}</p>
                  {a.opportunity && <p className="text-xs text-violet-800">Situação: {a.opportunity}</p>}
                  {a.objective && <p className="text-xs text-slate-600">Objetivo: {a.objective}</p>}
                  <p className="text-xs text-slate-600">
                    {a.topic ? `${a.topic.code} — ${a.topic.name} · ` : ''}Responsável: {a.owner ?? '—'} · Prazo: <span className={late ? 'font-semibold text-rose-700' : ''}>{dayBr(a.dueDate)}{late ? ' (atrasado)' : ''}</span>
                  </p>
                  {(a.goal || a.indicator) && <p className="text-xs text-slate-600">{a.goal ? `Meta: ${a.goal}` : ''}{a.goal && a.indicator ? ' · ' : ''}{a.indicator ? `Indicador: ${a.indicator}` : ''}</p>}
                  {a.status === 'CONCLUIDO' && <p className="text-xs text-emerald-800">Evidência: {a.evidence ?? '—'} {a.evidenceUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1 text-sky-700 underline">Anexo {i + 1}</a>)}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className={`rounded border px-2 py-0.5 text-xs ${PRIORITIES[a.priority]?.badge ?? ''}`}>{PRIORITIES[a.priority]?.label ?? a.priority}</span>
                  <span className={`rounded border px-2 py-0.5 text-xs ${ACTION_STATUS[a.status]?.badge ?? ''}`}>{ACTION_STATUS[a.status]?.label ?? a.status}</span>
                  {a.status === 'SUGERIDO' && <Button size="sm" onClick={() => void decide(a, 'PLANEJADO')}>Aprovar</Button>}
                  {a.status === 'SUGERIDO' && <Button size="sm" variant="outline" onClick={() => void decide(a, 'DESCARTADO')}>Descartar</Button>}
                  {a.status === 'DESCARTADO' && <Button size="sm" variant="outline" onClick={() => void decide(a, 'PLANEJADO')}>Aprovar</Button>}
                  {!['CONCLUIDO', 'SUGERIDO', 'DESCARTADO'].includes(a.status) && <Button size="sm" variant="ghost" onClick={() => setEditing({ ...toForm(a), status: 'CONCLUIDO' })} aria-label="Concluir"><CheckCircle2 className="h-4 w-4 text-emerald-700" /></Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(toForm(a))} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void remove(a)} aria-label="Excluir"><Trash2 className="h-4 w-4" /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>

      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o) setEditing(null); }}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader><DialogTitle>{editing.id ? 'Editar plano' : 'Novo plano'}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label htmlFor="a-topic">Tema</Label>
                <select id="a-topic" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={editing.topicId} onChange={(e) => setEditing({ ...editing, topicId: e.target.value })}>
                  <option value="">Sem tema específico</option>
                  {topics.map((t) => <option key={t.id} value={t.id}>{t.code} — {t.name}</option>)}
                </select>
              </div>
              <div><Label htmlFor="a-desc">Ação</Label><textarea id="a-desc" className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={2000} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></div>
              <div><Label htmlFor="a-obj">Objetivo</Label><Input id="a-obj" maxLength={1000} value={editing.objective} onChange={(e) => setEditing({ ...editing, objective: e.target.value })} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="a-goal">Meta</Label><Input id="a-goal" maxLength={500} value={editing.goal} onChange={(e) => setEditing({ ...editing, goal: e.target.value })} /></div>
                <div><Label htmlFor="a-ind">Indicador</Label><Input id="a-ind" maxLength={500} value={editing.indicator} onChange={(e) => setEditing({ ...editing, indicator: e.target.value })} /></div>
                <div><Label htmlFor="a-owner">Responsável</Label><Input id="a-owner" maxLength={150} value={editing.owner} onChange={(e) => setEditing({ ...editing, owner: e.target.value })} /></div>
                <div><Label htmlFor="a-due">Prazo</Label><Input id="a-due" type="date" value={editing.dueDate} onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })} /></div>
              </div>
              <div>
                <Label htmlFor="a-status">Status</Label>
                <select id="a-status" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                  {Object.entries(ACTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="a-pri">Prioridade</Label>
                  <select id="a-pri" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={editing.priority} onChange={(e) => setEditing({ ...editing, priority: e.target.value })}>
                    {Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
                <div><Label htmlFor="a-opp">Situação que motivou</Label><Input id="a-opp" maxLength={1000} value={editing.opportunity} onChange={(e) => setEditing({ ...editing, opportunity: e.target.value })} /></div>
              </div>
              <div>
                <Label htmlFor="a-ev">Evidência da execução{editing.status === 'CONCLUIDO' ? ' (obrigatória para concluir)' : ''}</Label>
                <textarea id="a-ev" className="min-h-16 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={3000} value={editing.evidence} onChange={(e) => setEditing({ ...editing, evidence: e.target.value })} />
              </div>
              <AttachmentPicker urls={editing.evidenceUrls} onChange={(urls) => setEditing({ ...editing, evidenceUrls: urls })} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
              <Button disabled={saving || editing.description.trim().length < 3} onClick={() => void save(editing)}>{saving ? 'Salvando…' : 'Salvar'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
