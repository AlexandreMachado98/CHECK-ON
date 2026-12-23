'use client';

import { useCallback, useEffect, useState } from 'react';
import { Paperclip, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InlineDate } from '@/components/inline-date';
import { Label } from '@/components/ui/label';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { CONSULTATION_METHODS, RELATION_HELP, isStaffGroup, type EsgGroup } from '@/lib/esg';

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

const emptyConsultation = () => ({ groupId: '', method: 'ATA', title: '', description: '', date: new Date().toISOString().slice(0, 10), attachmentUrls: [] as string[] });

/** Partes interessadas: públicos (ativar, peso, palavras) e outros métodos de consulta com evidências anexadas. */
export function EsgGroups({ year }: { year: number }) {
  const [groups, setGroups] = useState<EsgGroup[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [form, setForm] = useState(emptyConsultation);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => Promise.all([api.get<EsgGroup[]>('/esg/groups'), api.get<Consultation[]>('/esg/consultations', { params: { year } })])
    .then(([g, c]) => { setGroups(g.data); setConsultations(c.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar as partes interessadas.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  async function patch(g: EsgGroup, body: Partial<EsgGroup>) {
    try { await api.patch(`/esg/groups/${g.id}`, body); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível salvar.')); }
  }
  async function add() {
    try { await api.post('/esg/groups', { name: newName.trim() }); setNewName(''); notify('Público cadastrado.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível cadastrar.')); }
  }
  async function removeGroup(g: EsgGroup) {
    if (!(await confirmAction({ title: `Excluir "${g.name}"?`, message: 'Público com respostas não pode ser excluído: desative-o.', confirmLabel: 'Excluir', danger: true }))) return;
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
        <CardHeader className="border-b"><CardTitle className="text-base">Públicos (stakeholders)</CardTitle></CardHeader>
        <CardContent className="p-0">
          <p className="px-4 pt-3 text-xs text-slate-600">Nenhum público é obrigatório nos questionários. O peso entra na média ponderada (todos com peso 1 = média simples). As palavras servem para sugerir os temas de cada público. {RELATION_HELP}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600"><tr><th className="px-4 py-2">Público</th><th className="px-4 py-2">No formulário</th><th className="px-4 py-2">Ativo</th><th className="px-4 py-2">Peso</th><th className="px-4 py-2">Palavras para sugerir temas</th><th className="px-4 py-2" /></tr></thead>
              <tbody className="divide-y">
                {groups.map((g) => (
                  <tr key={g.id} className={g.active ? '' : 'text-slate-400'}>
                    <td className="px-4 py-2 font-medium">{g.name}</td>
                    <td className="px-4 py-2 text-xs">{isStaffGroup(g.name) ? <span className="whitespace-nowrap rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-800">Funcionário → grupo</span> : <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-700">Externo</span>}</td>
                    <td className="px-4 py-2"><input type="checkbox" checked={g.active} onChange={(e) => void patch(g, { active: e.target.checked })} aria-label={`Ativar ${g.name}`} /></td>
                    <td className="px-4 py-2"><input type="number" min={0} max={100} step={0.5} defaultValue={g.weight} className="h-8 w-20 rounded-md border border-slate-300 px-2" onBlur={(e) => { const v = Number(e.target.value); if (v !== g.weight && v >= 0) void patch(g, { weight: v }); }} aria-label={`Peso de ${g.name}`} /></td>
                    <td className="px-4 py-2"><input defaultValue={g.keywords ?? ''} maxLength={1000} className="h-8 w-full min-w-48 rounded-md border border-slate-300 px-2 text-xs" onBlur={(e) => { if (e.target.value !== (g.keywords ?? '')) void patch(g, { keywords: e.target.value }); }} aria-label={`Palavras de ${g.name}`} /></td>
                    <td className="px-4 py-2 text-right"><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void removeGroup(g)} aria-label={`Excluir ${g.name}`}><Trash2 className="h-4 w-4" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2 border-t p-4">
            <Input placeholder="Novo público (ex.: Órgãos públicos)" maxLength={120} value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Button disabled={newName.trim().length < 2} onClick={() => void add()}><Plus className="mr-1.5 h-4 w-4" />Cadastrar</Button>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b"><CardTitle className="text-base">Outros métodos de consulta ({year})</CardTitle></CardHeader>
        <CardContent className="space-y-4 pt-4">
          <p className="text-xs text-slate-600">Para públicos que não responderam o questionário: atas de reunião, auditorias, requisitos contratuais, entrevistas e documentos, com o arquivo comprobatório.</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><Label htmlFor="c-method">Método</Label><select id="c-method" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{Object.entries(CONSULTATION_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><Label htmlFor="c-group">Público</Label><select id="c-group" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}><option value="">(não se aplica)</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
            <div className="sm:col-span-2"><Label htmlFor="c-title">Título *</Label><Input id="c-title" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div><Label htmlFor="c-date">Data *</Label><Input id="c-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
            <div className="sm:col-span-3"><Label htmlFor="c-desc">Resumo</Label><Input id="c-desc" maxLength={3000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          </div>
          <AttachmentPicker urls={form.attachmentUrls} onChange={(urls) => setForm({ ...form, attachmentUrls: urls })} />
          <Button disabled={saving || form.title.trim().length < 3 || !form.date} onClick={() => void saveConsultation()}>{saving ? 'Salvando…' : 'Registrar consulta'}</Button>
          <ul className="divide-y border-t text-sm">
            {!consultations.length && <li className="py-3 text-slate-500">Nenhum registro em {year}.</li>}
            {consultations.map((c) => (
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
