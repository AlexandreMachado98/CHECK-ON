'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, ImageUp, Paperclip, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { EVIDENCE_KINDS, dayBr, type CensusDetail } from '@/lib/census';
import { todayLocal } from '@/lib/esg';
import { downloadCensusPdf, downloadCensusXlsx, type CensusReport } from '@/lib/census-report';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InlineDate } from '@/components/inline-date';
import { Label } from '@/components/ui/label';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import type { Logo } from './communication';
import type { CensusTabProps } from './page';

type Evidence = { id: string; censusId: string | null; referenceYear: number; kind: string; title: string; description: string | null; date: string; attachmentUrls: string[]; createdByName: string | null };
type AuditEntry = { id: string; at: string; actorName: string | null; entity: string; action: string; detail: string | null };

/** Anexos (PDF ou imagem até 4 MB) enviados pela plataforma. */
export function CensusAttachmentPicker({ urls, onChange }: { urls: string[]; onChange: (urls: string[]) => void }) {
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
          try {
            const body = new FormData();
            body.append('file', file);
            const { data } = await api.post<{ url: string }>('/censo/upload', body);
            onChange([...urls, data.url]);
          } catch (err) { notify(apiErrorMessage(err, 'Não foi possível enviar o arquivo.')); } finally { setBusy(false); }
        }} />
      </label>
      {urls.map((u, i) => <p key={u} className="flex items-center gap-2 text-xs"><a href={u} target="_blank" rel="noreferrer" className="text-sky-700 underline">Anexo {i + 1}</a><button type="button" className="text-rose-700" onClick={() => onChange(urls.filter((x) => x !== u))}>remover</button></p>)}
    </div>
  );
}

const emptyEvidence = () => ({ kind: 'COMUNICADO', title: '', description: '', date: new Date().toISOString().slice(0, 10), attachmentUrls: [] as string[] });

/** Relatórios e evidências: logo oficial, evidências anexadas, análise e validação da gestão, PDF/Excel e histórico de alterações. */
export function CensusReports({ selected, reload }: CensusTabProps) {
  const [logo, setLogo] = useState<Logo | null>(null);
  const [detail, setDetail] = useState<CensusDetail | null>(null);
  const [evidences, setEvidences] = useState<Evidence[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyEvidence);
  const [val, setVal] = useState({ analystName: '', analysisSummary: '', validatedByName: '', validationRole: '', validationDecision: '' });
  const [busy, setBusy] = useState('');

  const load = useCallback(() => Promise.all([
    api.get<Logo>('/censo/logo'),
    api.get<Evidence[]>('/censo/evidences', { params: selected ? { year: selected.referenceYear } : {} }),
    api.get<AuditEntry[]>('/censo/audit'),
    selected ? api.get<CensusDetail>(`/censo/censuses/${selected.id}`) : Promise.resolve(null),
  ]).then(([l, e, a, d]) => {
    setLogo(l.data); setEvidences(e.data); setAudit(a.data); setError('');
    const c = d?.data ?? null;
    setDetail(c);
    if (c) setVal({ analystName: c.analystName ?? '', analysisSummary: c.analysisSummary ?? '', validatedByName: c.validatedByName ?? '', validationRole: c.validationRole ?? '', validationDecision: c.validationDecision ?? '' });
  }).catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar.'))), [selected]);
  useEffect(() => { void load(); }, [load]);

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { notify('A logo precisa ser PNG, JPG ou WEBP.'); return; }
    const body = new FormData();
    body.append('file', file);
    try { const { data } = await api.put<Logo>('/censo/logo', body); setLogo(data); notify('Logo cadastrada.', 'success'); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível enviar a logo.')); }
  }
  async function saveEvidence() {
    try {
      await api.post('/censo/evidences', { ...form, title: form.title.trim(), description: form.description.trim() || null, censusId: selected?.id ?? null, referenceYear: selected?.referenceYear ?? new Date().getFullYear() });
      notify('Evidência registrada.', 'success'); setForm(emptyEvidence()); void load();
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível registrar.')); }
  }
  async function removeEvidence(e: Evidence) {
    if (!(await confirmAction({ title: 'Excluir a evidência?', message: e.title, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/censo/evidences/${e.id}`); void load(); } catch (err) { notify(apiErrorMessage(err, 'Não foi possível excluir.')); }
  }
  async function saveValidation() {
    try {
      await api.put(`/censo/censuses/${selected!.id}/validation`, { analystName: val.analystName.trim() || null, analysisSummary: val.analysisSummary.trim() || null, validatedByName: val.validatedByName.trim(), validationRole: val.validationRole.trim() || null, validationDecision: val.validationDecision.trim() });
      notify('Análise e validação registradas.', 'success'); void load(); void reload();
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível registrar.')); }
  }
  const [sentAt, setSentAt] = useState(todayLocal);
  async function exportReport(kind: 'pdf' | 'xlsx') {
    setBusy(kind);
    try {
      const { data } = await api.get<CensusReport>(`/censo/censuses/${selected!.id}/report`);
      if (kind === 'pdf') await downloadCensusPdf(data, sentAt); else await downloadCensusXlsx(data, sentAt);
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível gerar o relatório.')); } finally { setBusy(''); }
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  return (
    <div className="space-y-4">
      <Card className="shadow-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-3">
          <CardTitle className="text-base">Relatório para auditoria{selected ? ` — ${selected.title}` : ''}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm text-slate-700" title="Sai no relatório; a hora real em que o sistema gerou o arquivo também aparece.">Data de envio<Input type="date" className="h-9 w-40" value={sentAt} max="2100-12-31" onChange={(e) => setSentAt(e.target.value || todayLocal())} aria-label="Data de envio do relatório" /></label>
            <Button disabled={!selected || !!busy} onClick={() => void exportReport('pdf')}><FileDown className="mr-1 h-4 w-4" />{busy === 'pdf' ? 'Gerando…' : 'PDF'}</Button>
            <Button variant="outline" disabled={!selected || !!busy} onClick={() => void exportReport('xlsx')}><FileSpreadsheet className="mr-1 h-4 w-4" />{busy === 'xlsx' ? 'Gerando…' : 'Excel (.xlsx)'}</Button>
          </div>
        </CardHeader>
        <CardContent className="pt-3 text-sm text-slate-600">
          Capa com a logo, objetivo, metodologia, período, questionário, elegíveis, participação, resultados consolidados, gráficos, comparação anual, oportunidades, planos, evidências, análise e validação. Só dados registrados; nunca respostas individuais.
          {!selected && <p className="mt-1 text-amber-700">Escolha uma aplicação nos filtros acima.</p>}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="border-b py-3"><CardTitle className="text-base">Logo oficial da empresa</CardTitle></CardHeader>
          <CardContent className="space-y-2 pt-3 text-sm">
            {logo?.logoUrl
              ? <img src={logo.logoUrl} alt={`Logo ${logo.companyName}`} className="max-h-20 max-w-[60%] object-contain" />
              : <p className="text-amber-700">Nenhuma logo cadastrada. Comunicados e relatórios saem sem logo (nunca com outra).</p>}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50"><ImageUp className="h-4 w-4" />{logo?.logoUrl ? 'Trocar logo' : 'Enviar logo'} (PNG, JPG ou WEBP)
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void uploadLogo(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <p className="text-xs text-slate-500">Usada sem alterações no cartaz, no comunicado e na capa do relatório.</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="border-b py-3"><CardTitle className="text-base">Análise e validação da gestão</CardTitle></CardHeader>
          <CardContent className="space-y-2 pt-3">
            {!selected ? <p className="text-sm text-slate-500">Escolha uma aplicação.</p> : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div><Label htmlFor="v-an">Responsável pela análise</Label><Input id="v-an" maxLength={150} value={val.analystName} onChange={(e) => setVal({ ...val, analystName: e.target.value })} /></div>
                  <div><Label htmlFor="v-by">Validado por *</Label><Input id="v-by" maxLength={150} value={val.validatedByName} onChange={(e) => setVal({ ...val, validatedByName: e.target.value })} /></div>
                  <div className="sm:col-span-2"><Label htmlFor="v-role">Cargo de quem valida</Label><Input id="v-role" maxLength={150} value={val.validationRole} onChange={(e) => setVal({ ...val, validationRole: e.target.value })} /></div>
                </div>
                <div><Label htmlFor="v-sum">Síntese da análise</Label><textarea id="v-sum" rows={2} maxLength={5000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={val.analysisSummary} onChange={(e) => setVal({ ...val, analysisSummary: e.target.value })} /></div>
                <div><Label htmlFor="v-dec">Decisão da gestão *</Label><textarea id="v-dec" rows={2} maxLength={5000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={val.validationDecision} onChange={(e) => setVal({ ...val, validationDecision: e.target.value })} /></div>
                <Button size="sm" disabled={val.validatedByName.trim().length < 3 || val.validationDecision.trim().length < 10} onClick={() => void saveValidation()}>Registrar</Button>
                {detail?.validatedAt && <p className="text-xs text-slate-500">Última validação: {detail.validatedByName} em {dayBr(detail.validatedAt)}.</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="border-b py-3"><CardTitle className="text-base">Evidências{selected ? ` (${selected.referenceYear})` : ''}</CardTitle></CardHeader>
        <CardContent className="space-y-3 pt-3">
          <div className="grid gap-2 sm:grid-cols-[14rem_1fr_10rem]">
            <select aria-label="Tipo" className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(EVIDENCE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <Input aria-label="Título" placeholder="Título" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input aria-label="Data" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          <textarea aria-label="Descrição" placeholder="Descrição (opcional)" rows={2} maxLength={3000} className="w-full rounded-md border border-slate-300 p-2 text-sm" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <CensusAttachmentPicker urls={form.attachmentUrls} onChange={(urls) => setForm({ ...form, attachmentUrls: urls })} />
          <Button size="sm" disabled={form.title.trim().length < 3 || !form.date} onClick={() => void saveEvidence()}>Registrar evidência</Button>
          <ul className="divide-y border-t text-sm">
            {!evidences.length && <li className="py-3 text-slate-500">Nenhuma evidência registrada.</li>}
            {evidences.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{e.title}</p>
                  <p className="text-xs text-slate-600">{EVIDENCE_KINDS[e.kind] ?? e.kind} · <InlineDate value={e.date} label={e.title} onSave={async (d) => { try { await api.patch(`/censo/evidences/${e.id}/date`, { date: d }); notify('Data alterada.', 'success'); void load(); } catch (err) { notify(apiErrorMessage(err, 'Não foi possível alterar a data.')); } }} />{e.createdByName ? ` · ${e.createdByName}` : ''}</p>
                  {e.description && <p className="text-xs text-slate-600">{e.description}</p>}
                  <p className="text-xs">{e.attachmentUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="mr-2 text-sky-700 underline">Anexo {i + 1}</a>)}{!e.attachmentUrls.length && <span className="text-amber-700">Sem anexo comprobatório</span>}</p>
                </div>
                <Button size="sm" variant="ghost" className="text-rose-700" aria-label="Excluir evidência" onClick={() => void removeEvidence(e)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b py-3"><CardTitle className="text-base">Histórico de alterações</CardTitle></CardHeader>
        <CardContent className="pt-3">
          <ul className="max-h-72 divide-y overflow-y-auto text-sm">
            {!audit.length && <li className="py-2 text-slate-500">Sem registros.</li>}
            {audit.map((h) => <li key={h.id} className="py-1.5"><p className="text-xs text-slate-500">{new Date(h.at).toLocaleString('pt-BR')} · {h.actorName ?? '—'}</p><p>{h.entity} · {h.action}{h.detail ? ` — ${h.detail}` : ''}</p></li>)}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
