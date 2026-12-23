'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { ACTION_STATUS, PRIORITIES, dayBr } from '@/lib/census';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { CensusAttachmentPicker } from './reports';
import type { CensusTabProps } from './page';

type Plan = {
  id: string; censusId: string | null; referenceYear: number; indicator: string | null; opportunity: string | null; description: string; objective: string | null; goal: string | null;
  owner: string | null; dueDate: string | null; priority: string; status: string; suggested: boolean; evidence: string | null; evidenceUrls: string[]; effectiveness: string | null; approvedByName: string | null;
};
type Form = Omit<Plan, 'id' | 'censusId' | 'referenceYear' | 'suggested' | 'approvedByName'> & { id?: string };
const empty = (): Form => ({ indicator: '', opportunity: '', description: '', objective: '', goal: '', owner: '', dueDate: '', priority: 'MEDIA', status: 'PLANEJADO', evidence: '', evidenceUrls: [], effectiveness: '' });

/** Planos de ação: manuais ou sugeridos pelos indicadores (sugestão fica em rascunho até aprovação). */
export function CensusActions({ selected, year }: CensusTabProps) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const refYear = selected?.referenceYear ?? year ?? new Date().getFullYear();

  const load = useCallback(() => api.get<Plan[]>('/censo/actions', { params: { year: refYear } })
    .then((r) => { setPlans(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os planos.'))), [refYear]);
  useEffect(() => { void load(); }, [load]);

  const toForm = (p: Plan): Form => ({ id: p.id, indicator: p.indicator ?? '', opportunity: p.opportunity ?? '', description: p.description, objective: p.objective ?? '', goal: p.goal ?? '', owner: p.owner ?? '', dueDate: p.dueDate?.slice(0, 10) ?? '', priority: p.priority, status: p.status, evidence: p.evidence ?? '', evidenceUrls: p.evidenceUrls, effectiveness: p.effectiveness ?? '' });

  async function save(f: Form) {
    if (f.status === 'CONCLUIDO' && !f.evidence?.trim() && !f.evidenceUrls.length) { notify('Para concluir, registre a evidência da execução.'); return; }
    setSaving(true);
    const body = { indicator: f.indicator?.trim() || null, opportunity: f.opportunity?.trim() || null, description: f.description.trim(), objective: f.objective?.trim() || null, goal: f.goal?.trim() || null, owner: f.owner?.trim() || null, dueDate: f.dueDate || null, priority: f.priority, status: f.status, evidence: f.evidence?.trim() || null, evidenceUrls: f.evidenceUrls, effectiveness: f.effectiveness?.trim() || null };
    try {
      if (f.id) await api.patch(`/censo/actions/${f.id}`, body);
      else await api.post('/censo/actions', { ...body, censusId: selected?.id ?? null, referenceYear: refYear });
      notify('Plano salvo.', 'success'); setEditing(null); void load();
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível salvar.')); } finally { setSaving(false); }
  }
  async function approve(p: Plan) {
    if (!(await confirmAction({ title: 'Aprovar a sugestão?', message: `${p.description}\n\nPassa de rascunho para planejado.`, confirmLabel: 'Aprovar' }))) return;
    try { await api.patch(`/censo/actions/${p.id}`, { status: 'PLANEJADO' }); notify('Sugestão aprovada.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível aprovar.')); }
  }
  async function discard(p: Plan) {
    try { await api.patch(`/censo/actions/${p.id}`, { status: 'CANCELADO' }); notify('Sugestão descartada (não será sugerida de novo).', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível descartar.')); }
  }
  async function remove(p: Plan) {
    if (!(await confirmAction({ title: 'Excluir este plano?', message: p.description, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/censo/actions/${p.id}`); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  const today = new Date().toISOString().slice(0, 10);
  const field = (k: keyof Form) => (e: { target: { value: string } }) => setEditing((f) => (f ? { ...f, [k]: e.target.value } : f));
  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-3">
        <CardTitle className="text-base">Planos de ação — {refYear}</CardTitle>
        <Button onClick={() => setEditing(empty())}><Plus className="mr-1 h-4 w-4" />Novo plano</Button>
      </CardHeader>
      <CardContent className="pt-3">
        <p className="mb-2 text-xs text-slate-500">O sistema sugere planos para cada situação dos indicadores ao encerrar o censo (ou em Indicadores → &quot;Sugerir planos de ação&quot;). Sugestões ficam em rascunho até a aprovação do gestor. Concluir exige evidência da execução.</p>
        {!plans.length && <p className="text-sm text-slate-500">Nenhum plano em {refYear}.</p>}
        <ul className="divide-y text-sm">
          {plans.map((p) => {
            const late = !['CONCLUIDO', 'CANCELADO', 'RASCUNHO'].includes(p.status) && p.dueDate && p.dueDate.slice(0, 10) < today;
            return (
              <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium">{p.description}</p>
                  <p className="text-xs text-slate-600">{p.indicator ? `${p.indicator} · ` : ''}Prioridade {PRIORITIES[p.priority] ?? p.priority} · Responsável: {p.owner ?? '—'} · Prazo: <span className={late ? 'font-semibold text-rose-700' : ''}>{dayBr(p.dueDate)}{late ? ' (atrasado)' : ''}</span></p>
                  {p.opportunity && <p className="text-xs text-slate-600">Oportunidade: {p.opportunity}</p>}
                  {(p.objective || p.goal) && <p className="text-xs text-slate-600">{p.objective ? `Objetivo: ${p.objective}` : ''}{p.objective && p.goal ? ' · ' : ''}{p.goal ? `Meta: ${p.goal}` : ''}</p>}
                  {(p.evidence || p.evidenceUrls.length > 0) && <p className="text-xs text-emerald-800">Evidência: {p.evidence ?? ''} {p.evidenceUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1 text-sky-700 underline">Anexo {i + 1}</a>)}</p>}
                  {p.effectiveness && <p className="text-xs text-slate-600">Eficácia: {p.effectiveness}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className={`rounded border px-2 py-0.5 text-xs ${ACTION_STATUS[p.status]?.badge ?? ''}`}>{ACTION_STATUS[p.status]?.label ?? p.status}</span>
                  {p.status === 'RASCUNHO' && <Button size="sm" variant="outline" onClick={() => void approve(p)}>Aprovar</Button>}
                  {p.status === 'RASCUNHO' && <Button size="sm" variant="outline" onClick={() => void discard(p)}>Descartar</Button>}
                  {!['CONCLUIDO', 'RASCUNHO', 'CANCELADO'].includes(p.status) && <Button size="sm" variant="ghost" aria-label="Concluir" onClick={() => setEditing({ ...toForm(p), status: 'CONCLUIDO' })}><CheckCircle2 className="h-4 w-4 text-emerald-700" /></Button>}
                  <Button size="sm" variant="ghost" aria-label="Editar" onClick={() => setEditing(toForm(p))}><Pencil className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" className="text-rose-700" aria-label="Excluir" onClick={() => void remove(p)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o) setEditing(null); }}>
          <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader><DialogTitle>{editing.id ? 'Editar plano' : 'Novo plano'}</DialogTitle></DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="p-ind">Indicador relacionado</Label><Input id="p-ind" maxLength={150} value={editing.indicator ?? ''} onChange={field('indicator')} /></div>
              <div><Label htmlFor="p-opp">Oportunidade de melhoria</Label><Input id="p-opp" maxLength={1000} value={editing.opportunity ?? ''} onChange={field('opportunity')} /></div>
              <div className="sm:col-span-2"><Label htmlFor="p-desc">Descrição da ação *</Label><textarea id="p-desc" rows={2} maxLength={2000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={editing.description} onChange={field('description')} /></div>
              <div><Label htmlFor="p-obj">Objetivo</Label><Input id="p-obj" maxLength={1000} value={editing.objective ?? ''} onChange={field('objective')} /></div>
              <div><Label htmlFor="p-goal">Meta</Label><Input id="p-goal" maxLength={500} value={editing.goal ?? ''} onChange={field('goal')} /></div>
              <div><Label htmlFor="p-owner">Responsável</Label><Input id="p-owner" maxLength={150} value={editing.owner ?? ''} onChange={field('owner')} /></div>
              <div><Label htmlFor="p-due">Prazo</Label><Input id="p-due" type="date" value={editing.dueDate ?? ''} onChange={field('dueDate')} /></div>
              <div><Label htmlFor="p-pri">Prioridade</Label><select id="p-pri" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={editing.priority} onChange={field('priority')}>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><Label htmlFor="p-st">Status</Label><select id="p-st" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={editing.status} onChange={field('status')}>{Object.entries(ACTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
              <div className="sm:col-span-2"><Label htmlFor="p-ev">Evidências de execução{editing.status === 'CONCLUIDO' ? ' (obrigatória para concluir)' : ''}</Label><textarea id="p-ev" rows={2} maxLength={3000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={editing.evidence ?? ''} onChange={field('evidence')} /></div>
              <div className="sm:col-span-2"><CensusAttachmentPicker urls={editing.evidenceUrls} onChange={(urls) => setEditing({ ...editing, evidenceUrls: urls })} /></div>
              <div className="sm:col-span-2"><Label htmlFor="p-eff">Avaliação de eficácia</Label><textarea id="p-eff" rows={2} maxLength={3000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={editing.effectiveness ?? ''} onChange={field('effectiveness')} /></div>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button><Button disabled={saving || editing.description.trim().length < 3} onClick={() => void save(editing)}>{saving ? 'Salvando…' : 'Salvar'}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
