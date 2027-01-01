'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Paperclip, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InlineDate } from '@/components/inline-date';
import { Label } from '@/components/ui/label';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { CONSULTATION_METHODS, RELATION_HELP, isStaffGroup, todayLocal, type EsgGroup } from '@/lib/esg';
import { nOf } from '@/lib/utils';

interface Consultation { id: string; groupName: string | null; method: string; title: string; description: string | null; date: string; attachmentUrls: string[]; createdByName: string | null }

/** Envia um anexo de evidência (PDF ou imagem, até 4 MB) e devolve o endereço. */
export async function uploadEvidence(file: File): Promise<string> {
  const body = new FormData();
  body.append('file', file);
  const { data } = await api.post<{ url: string }>('/esg/evidence', body);
  return data.url;
}

export function AttachmentPicker({ urls, onChange }: { urls: string[]; onChange: (urls: string[]) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-1">
      <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 ${busy ? 'opacity-60' : ''}`}>
        <Paperclip className="h-4 w-4" />{busy ? 'Enviando…' : 'Anexar arquivo (PDF ou imagem)'}
        <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy || urls.length >= 10} onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 4 * 1024 * 1024) { notify('O arquivo precisa ter até 4 MB.'); return; }
          setBusy(true);
          try { onChange([...urls, await uploadEvidence(file)]); } catch (err) { notify(apiErrorMessage(err, 'Não foi possível enviar o arquivo.')); } finally { setBusy(false); }
        }} />
      </label>
      {urls.map((u, i) => (
        <p key={u} className="flex items-center gap-2 text-xs"><a href={u} target="_blank" rel="noreferrer" className="text-sky-700 underline">Anexo {i + 1}</a><button type="button" className="text-rose-700" onClick={() => onChange(urls.filter((x) => x !== u))}>remover</button></p>
      ))}
    </div>
  );
}

const emptyConsultation = () => ({ groupId: '', method: 'ATA', title: '', description: '', date: todayLocal(), attachmentUrls: [] as string[] });

/** Partes interessadas: públicos (ativar, peso, palavras) e outros métodos de consulta com evidências anexadas. */
export function EsgGroups({ year }: { year: number }) {
  const [groups, setGroups] = useState<EsgGroup[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [form, setForm] = useState(emptyConsultation);
  const [saving, setSaving] = useState(false);
  const [coverage, setCoverage] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => Promise.all([
    api.get<EsgGroup[]>('/esg/groups'),
    api.get<Consultation[]>('/esg/consultations', { params: { year } }),
    api.get<{ groupId: string; responses: number }[]>('/esg/groups/coverage', { params: { year } }).catch(() => ({ data: [] })),
  ])
    .then(([g, c, cov]) => { setGroups(g.data); setConsultations(c.data); setCoverage(Object.fromEntries(cov.data.map((r) => [r.groupId, r.responses]))); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar as partes interessadas.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  async function patch(g: EsgGroup, body: Partial<EsgGroup>, done?: string) {
    try { await api.patch(`/esg/groups/${g.id}`, body); if (done) notify(done, 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível salvar.')); void load(); }
  }

  // Quem foi ouvido no ano: respostas nos questionários ou registro em outro método de consulta.
  const records = (g: EsgGroup) => consultations.filter((c) => c.groupName === g.name).length;
  const active = groups.filter((g) => g.active);
  const heard = active.filter((g) => (coverage[g.id] ?? 0) > 0 || records(g) > 0);
  const totalWeight = active.reduce((sum, g) => sum + g.weight, 0);
  const noAttachment = consultations.filter((c) => !c.attachmentUrls.length).length;
  const shownConsultations = filter ? consultations.filter((c) => (filter === '-' ? !c.groupName : c.groupName === filter)) : consultations;
  function consultFor(g: EsgGroup) {
    setForm({ ...emptyConsultation(), groupId: g.id });
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => document.getElementById('c-title')?.focus(), 400);
  }
  async function add() {
    if (groups.some((g) => g.name.trim().toLowerCase() === newName.trim().toLowerCase())) { notify('Já existe um público com esse nome.'); return; }
    try { await api.post('/esg/groups', { name: newName.trim() }); setNewName(''); notify('Público cadastrado.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível cadastrar.')); }
  }
  async function removeGroup(g: EsgGroup) {
    if (coverage[g.id]) { notify('Este público já tem respostas: desative-o em vez de excluir (as respostas ficam como evidência).'); return; }
    if (!(await confirmAction({ title: `Excluir "${g.name}"?`, message: 'Não tem como desfazer. Se ele já respondeu algum questionário, desative-o em vez de excluir.', confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/esg/groups/${g.id}`); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }
  async function saveConsultation() {
    setSaving(true);
    try {
      await api.post('/esg/consultations', { ...form, groupId: form.groupId || null, description: form.description.trim() || null, referenceYear: year });
      notify('Consulta registrada.', 'success');
      setForm(emptyConsultation());
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível registrar.'));
    } finally {
      setSaving(false);
    }
  }
  async function removeConsultation(c: Consultation) {
    if (!(await confirmAction({ title: 'Excluir registro?', message: `"${c.title}" deixa de constar como evidência.`, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/esg/consultations/${c.id}`); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <Card className="shadow-sm">
        <CardHeader className="border-b">
          <CardTitle className="text-base">Públicos (stakeholders)</CardTitle>
          {active.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1 text-xs">
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5">{nOf(active.length, 'ativo', 'ativos')} de {groups.length}</span>
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">{nOf(heard.length, 'ouvido', 'ouvidos')} em {year}</span>
              {active.length - heard.length > 0 && <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900">{nOf(active.length - heard.length, 'ativo', 'ativos')} sem consulta em {year}</span>}
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <p className="px-4 pt-3 text-xs text-slate-600">Nenhum público é obrigatório nos questionários. O peso entra na média ponderada (todos com peso 1 = média simples). As palavras servem para sugerir os temas de cada público. {RELATION_HELP}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Público</th><th className="px-4 py-2">No formulário</th><th className="px-4 py-2">Ativo</th><th className="px-4 py-2">Peso</th><th className="px-4 py-2">Ouvido em {year}</th><th className="px-4 py-2">Palavras para sugerir temas</th><th className="px-4 py-2" /></tr></thead>
              <tbody className="divide-y">
                {groups.map((g) => (
                  <tr key={g.id} className={g.active ? '' : 'text-slate-400'}>
                    <td className="min-w-[14rem] px-4 py-2 font-medium">
                      {renaming === g.id
                        ? <input autoFocus defaultValue={g.name} maxLength={120} className="h-8 w-full rounded-md border border-slate-300 px-2" aria-label={`Novo nome de ${g.name}`}
                            onBlur={(e) => { const v = e.target.value.trim(); setRenaming(null); if (v.length >= 2 && v !== g.name) void patch(g, { name: v }, 'Nome alterado.'); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }} />
                        : <span className="inline-flex items-start gap-1">{g.name}<button type="button" className="mt-0.5 text-slate-400 hover:text-slate-700" title="Renomear" aria-label={`Renomear ${g.name}`} onClick={() => setRenaming(g.id)}><Pencil className="h-3.5 w-3.5" /></button></span>}
                      {!g.active && <span className="block text-xs font-normal">(inativo: não aparece nos questionários)</span>}
                    </td>
                    <td className="px-4 py-2 text-xs">{isStaffGroup(g.name) ? <span className="whitespace-nowrap rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-800">Funcionário → grupo</span> : <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-700">Externo</span>}</td>
                    <td className="px-4 py-2"><input type="checkbox" checked={g.active} onChange={(e) => void patch(g, { active: e.target.checked })} aria-label={`Ativar ${g.name}`} /></td>
                    <td className="whitespace-nowrap px-4 py-2"><input type="number" min={0} max={100} step={0.5} defaultValue={g.weight} className="h-8 w-16 rounded-md border border-slate-300 px-2" onBlur={(e) => { const v = Number(e.target.value); if (v !== g.weight && v >= 0 && v <= 100) void patch(g, { weight: v }, `Peso de ${g.name}: ${v}.`); else e.target.value = String(g.weight); }} aria-label={`Peso de ${g.name}`} />
                      {g.active && totalWeight > 0 && <span className="ml-1.5 text-xs text-slate-500" title="Participação na média ponderada">{Math.round((g.weight / totalWeight) * 100)}%</span>}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {(coverage[g.id] ?? 0) > 0 || records(g) > 0
                        ? <span className="text-emerald-800">{[coverage[g.id] ? nOf(coverage[g.id], 'resposta', 'respostas') : null, records(g) ? nOf(records(g), 'registro', 'registros') : null].filter(Boolean).join(' · ')}</span>
                        : g.active ? <button type="button" className="whitespace-nowrap text-amber-800 underline" onClick={() => consultFor(g)} title="Registrar ata, entrevista, auditoria ou documento para este público">Sem consulta: registrar</button> : <span>—</span>}
                    </td>
                    <td className="px-4 py-2"><input defaultValue={g.keywords ?? ''} maxLength={1000} className="h-8 w-full min-w-40 rounded-md border border-slate-300 px-2 text-xs" onBlur={(e) => { if (e.target.value !== (g.keywords ?? '')) void patch(g, { keywords: e.target.value }, 'Palavras salvas.'); }} aria-label={`Palavras de ${g.name}`} /></td>
                    <td className="px-4 py-2 text-right"><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void removeGroup(g)} aria-label={`Excluir ${g.name}`}><Trash2 className="h-4 w-4" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2 border-t p-4">
            <Input placeholder="Novo público (ex.: Órgãos públicos)" maxLength={120} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim().length >= 2) void add(); }} />
            <Button disabled={newName.trim().length < 2} onClick={() => void add()}><Plus className="mr-1.5 h-4 w-4" />Cadastrar</Button>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b">
          <CardTitle className="text-base">Outros métodos de consulta ({year})</CardTitle>
          <p className="text-xs text-slate-600">Para públicos que não responderam o questionário: atas de reunião, auditorias, requisitos contratuais, entrevistas e documentos, com o arquivo comprobatório.</p>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div ref={formRef} className="scroll-mt-24 space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          <p className="text-sm font-semibold text-slate-800">Registrar consulta</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><Label htmlFor="c-method">Método</Label><select id="c-method" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{Object.entries(CONSULTATION_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><Label htmlFor="c-group">Público</Label><select id="c-group" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}><option value="">(não se aplica)</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
            <div className="sm:col-span-2"><Label htmlFor="c-title">Título *</Label><Input id="c-title" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div><Label htmlFor="c-date">Data *</Label><Input id="c-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
            <div className="sm:col-span-3"><Label htmlFor="c-desc">Resumo</Label><Input id="c-desc" maxLength={3000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          </div>
          <AttachmentPicker urls={form.attachmentUrls} onChange={(urls) => setForm({ ...form, attachmentUrls: urls })} />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={saving || form.title.trim().length < 3 || !form.date} onClick={() => void saveConsultation()}>{saving ? 'Salvando…' : 'Registrar consulta'}</Button>
            {form.title.trim().length < 3 && <span className="text-xs text-slate-500">Informe o título (mínimo 3 letras).</span>}
            {form.title.trim().length >= 3 && !form.attachmentUrls.length && <span className="text-xs text-amber-700">Sem anexo: dá para registrar, mas a evidência fica mais fraca.</span>}
          </div>
          </div>
          {consultations.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span>{nOf(consultations.length, 'registro', 'registros')}{noAttachment ? <span className="text-amber-700"> · {noAttachment} sem anexo comprobatório</span> : ''}</span>
              <select aria-label="Filtrar por público" className="h-8 rounded-md border border-slate-300 bg-white px-2" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">Todos os públicos</option>
                {[...new Set(consultations.map((c) => c.groupName).filter((n): n is string => !!n))].map((n) => <option key={n} value={n}>{n}</option>)}
                {consultations.some((c) => !c.groupName) && <option value="-">(sem público)</option>}
              </select>
            </div>
          )}
          <ul className="divide-y border-t text-sm">
            {!consultations.length && <li className="py-3 text-slate-500">Nenhum registro em {year}. Use o formulário acima para atas, entrevistas, auditorias ou documentos dos públicos que não responderam o questionário.</li>}
            {shownConsultations.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{c.title}</p>
                  <p className="text-xs text-slate-600">{CONSULTATION_METHODS[c.method] ?? c.method} · <InlineDate value={c.date} label={c.title} onSave={async (d) => { try { await api.patch(`/esg/consultations/${c.id}/date`, { date: d }); notify('Data alterada.', 'success'); void load(); } catch (err) { notify(apiErrorMessage(err, 'Não foi possível alterar a data.')); } }} />{c.groupName ? ` · ${c.groupName}` : ''}{c.createdByName ? ` · registrado por ${c.createdByName}` : ''}</p>
                  {c.description && <p className="text-xs text-slate-600">{c.description}</p>}
                  <p className="text-xs">{c.attachmentUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="mr-2 text-sky-700 underline">Anexo {i + 1}</a>)}{!c.attachmentUrls.length && <span className="text-amber-700">Sem anexo comprobatório</span>}</p>
                </div>
                <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void removeConsultation(c)} aria-label="Excluir registro"><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
