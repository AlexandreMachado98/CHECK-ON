'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { LateTag, PRIORITY_BADGE, PlanSummary, PlanTabs, isLate, isOpen, sortPlans, tabOf, type PlanTab } from '@/components/action-plans';
import { nOf } from '@/lib/utils';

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
  const [tab, setTab] = useState<PlanTab>('planos');
  const [search, setSearch] = useState('');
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
    try { await api.patch(`/censo/actions/${p.id}`, { status: 'PLANEJADO' }); notify('Aprovada: virou plano. Defina responsável e prazo em Editar.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível aprovar.')); }
  }
  async function approveAll(list: Plan[]) {
    if (!(await confirmAction({ title: `Aprovar ${nOf(list.length, 'sugestão', 'sugestões')}?`, message: 'Todas viram planos "Planejado". Depois defina responsável e prazo de cada um.', confirmLabel: 'Aprovar todas' }))) return;
    let ok = 0;
    try {
      for (const p of list) { await api.patch(`/censo/actions/${p.id}`, { status: 'PLANEJADO' }); ok++; }
      notify(`${nOf(ok, 'sugestão aprovada', 'sugestões aprovadas')}. Defina responsável e prazo de cada plano.`, 'success');
      setTab('planos');
    } catch (e) { notify(apiErrorMessage(e, `${ok} de ${list.length} aprovadas; as demais falharam.`)); }
    void load();
  }
  function exportCsv(list: Plan[]) {
    void downloadSheet('Planos de ação do censo', `planos-acao-censo-${refYear}${tab === 'planos' ? '' : `-${tab}`}.xlsx`, [
      ['Indicador', 'Ação', 'Situação que motivou', 'Prioridade', 'Objetivo', 'Meta', 'Responsável', 'Prazo', 'Status', 'Evidência', 'Anexos', 'Eficácia'],
      ...list.map((p) => [p.indicator ?? '', p.description, p.opportunity ?? '', PRIORITIES[p.priority] ?? p.priority, p.objective ?? '', p.goal ?? '', p.owner ?? '', dayBr(p.dueDate), ACTION_STATUS[p.status]?.label ?? p.status, p.evidence ?? '', String(p.evidenceUrls.length), p.effectiveness ?? ''].map(csvSafe)),
    ]);
  }
  async function discard(p: Plan) {
    try { await api.patch(`/censo/actions/${p.id}`, { status: 'CANCELADO' }); notify('Sugestão descartada (não será sugerida de novo).', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível descartar.')); }
  }
  async function remove(p: Plan) {
    if (!(await confirmAction({ title: 'Excluir este plano?', message: p.description, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/censo/actions/${p.id}`); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  const SUG = 'RASCUNHO', OUT = 'CANCELADO';
  const field = (k: keyof Form) => (e: { target: { value: string } }) => setEditing((f) => (f ? { ...f, [k]: e.target.value } : f));
  const counts: Record<PlanTab, number> = { planos: 0, sugestoes: 0, descartadas: 0 };
  for (const p of plans) counts[tabOf(p.status, SUG, OUT)]++;
  const q = search.trim().toLowerCase();
  const shown = sortPlans(plans.filter((p) => tabOf(p.status, SUG, OUT) === tab)
    .filter((p) => !q || [p.description, p.opportunity, p.owner, p.indicator].some((x) => x?.toLowerCase().includes(q))), SUG, OUT);
  const pending = plans.filter((p) => p.status === SUG);
  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-3">
        <CardTitle className="text-base">Planos de ação — {refYear}</CardTitle>
        <div className="flex flex-wrap gap-2">
          {shown.length > 0 && <Button variant="outline" onClick={() => exportCsv(shown)}><Download className="mr-1 h-4 w-4" />Exportar planilha</Button>}
          <Button onClick={() => setEditing(empty())}><Plus className="mr-1 h-4 w-4" />Novo plano</Button>
        </div>
      </CardHeader>
      <CardContent className="pt-3">
        <p className="mb-3 text-xs text-slate-500">O sistema sugere um plano para cada situação dos indicadores ao encerrar o censo (ou em Indicadores → &quot;Sugerir planos de ação&quot;). Sugestão só vira plano com a sua aprovação; concluir exige evidência.</p>
        <PlanTabs tab={tab} onTab={setTab} counts={counts}
          extra={tab === 'sugestoes' && pending.length > 1 ? <Button size="sm" variant="outline" onClick={() => void approveAll(pending)}>Aprovar todas ({pending.length})</Button> : null} />
        {tab === 'planos' && <PlanSummary plans={plans} sug={SUG} out={OUT} />}
        {plans.length > 5 && <Input className="mb-2 h-9" placeholder="Buscar plano…" aria-label="Buscar planos" value={search} onChange={(e) => setSearch(e.target.value)} />}
        {!shown.length && <p className="rounded-md border border-dashed p-4 text-center text-sm text-slate-500">{q ? 'Nada encontrado com essa busca.' : tab === 'sugestoes' ? 'Nenhuma sugestão aguardando aprovação.' : tab === 'descartadas' ? 'Nenhum plano descartado ou cancelado.' : counts.sugestoes ? `Nenhum plano em ${refYear} ainda. Há ${nOf(counts.sugestoes, 'sugestão', 'sugestões')} aguardando aprovação na aba Sugestões.` : `Nenhum plano em ${refYear}.`}</p>}
        <ul className="divide-y text-sm">
          {shown.map((p) => {
            const late = isLate(p, SUG, OUT);
            return (
              <li key={p.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded border px-2 py-0.5 text-xs ${ACTION_STATUS[p.status]?.badge ?? ''}`}>{p.status === SUG ? 'Sugestão' : ACTION_STATUS[p.status]?.label ?? p.status}</span>
                    <span className={`rounded border px-2 py-0.5 text-xs ${PRIORITY_BADGE[p.priority]?.badge ?? ''}`}>{PRIORITY_BADGE[p.priority]?.label ?? p.priority}</span>
                    {p.indicator && <span className="rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600">{p.indicator}</span>}
                  </div>
                  <p className="break-words font-medium">{p.description}</p>
                  {p.opportunity && <p className="break-words text-xs text-violet-800">Situação: {p.opportunity}</p>}
                  {(p.objective || p.goal) && <p className="text-xs text-slate-600">{p.objective ? `Objetivo: ${p.objective}` : ''}{p.objective && p.goal ? ' · ' : ''}{p.goal ? `Meta: ${p.goal}` : ''}</p>}
                  {p.status !== SUG && p.status !== OUT && (
                    <p className="text-xs text-slate-600">Responsável: {p.owner ?? (isOpen(p, SUG, OUT) ? <span className="text-amber-700">não definido</span> : '—')} · Prazo: {p.dueDate ? <span className={late ? 'font-semibold text-rose-700' : ''}>{dayBr(p.dueDate)}</span> : isOpen(p, SUG, OUT) ? <span className="text-amber-700">não definido</span> : '—'}{late && <> · <LateTag /></>}{p.approvedByName ? ` · aprovado por ${p.approvedByName}` : ''}</p>
                  )}
                  {(p.evidence || p.evidenceUrls.length > 0) && <p className="text-xs text-emerald-800">Evidência: {p.evidence ?? ''} {p.evidenceUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1 text-sky-700 underline">Anexo {i + 1}</a>)}</p>}
                  {p.effectiveness && <p className="text-xs text-slate-600">Eficácia: {p.effectiveness}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  {p.status === SUG && <Button size="sm" onClick={() => void approve(p)}>Aprovar</Button>}
                  {p.status === SUG && <Button size="sm" variant="outline" onClick={() => void discard(p)}>Descartar</Button>}
                  {p.status === OUT && <Button size="sm" variant="outline" onClick={() => void approve(p)}>Reaproveitar</Button>}
                  {isOpen(p, SUG, OUT) && <Button size="sm" variant="outline" onClick={() => setEditing({ ...toForm(p), status: 'CONCLUIDO' })}><CheckCircle2 className="mr-1 h-4 w-4 text-emerald-700" />Concluir</Button>}
                  <Button size="sm" variant="ghost" aria-label="Editar" title="Editar" onClick={() => setEditing(toForm(p))}><Pencil className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" className="text-rose-700" aria-label="Excluir" title="Excluir" onClick={() => void remove(p)}><Trash2 className="h-4 w-4" /></Button>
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
              <div><Label htmlFor="p-opp">Situação que motivou</Label><Input id="p-opp" maxLength={1000} value={editing.opportunity ?? ''} onChange={field('opportunity')} /></div>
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
