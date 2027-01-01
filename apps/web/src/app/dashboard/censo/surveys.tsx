'use client';

import { useState } from 'react';
import { Copy, Download, FileUp, ListChecks, Megaphone, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { CENSUS_STATUS, DEFAULT_TITLE, QUESTION_TYPES, dayBr, type Census, type CensusDetail } from '@/lib/census';
import { endDay } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { CensusQuestionsDialog, downloadCensusTemplate } from './question-editor';
import { CommunicationDialog } from './communication';
import type { CensusTabProps } from './page';
import { nOf } from '@/lib/utils';

const thisYear = () => new Date().getFullYear();

/** Configuração da aplicação: título, ano, unidade, período, elegíveis, orientações e privacidade. */
function SettingsDialog({ census, onClose, onSaved }: { census: CensusDetail; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    title: census.title, referenceYear: census.referenceYear, unitName: census.unitName ?? '', startsAt: census.startsAt?.slice(0, 10) ?? '', endsAt: endDay(census.endsAt),
    eligibleCount: census.eligibleCount ? String(census.eligibleCount) : '', description: census.description ?? '', privacyNotice: census.privacyNotice ?? '',
    minGroupSize: String(census.minGroupSize), retentionMonths: census.retentionMonths ? String(census.retentionMonths) : '',
  });
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      await api.put(`/censo/censuses/${census.id}`, {
        title: f.title.trim(), referenceYear: Number(f.referenceYear), unitName: f.unitName.trim() || null, startsAt: f.startsAt || null, endsAt: f.endsAt || null,
        eligibleCount: f.eligibleCount ? Number(f.eligibleCount) : null, description: f.description.trim() || null, privacyNotice: f.privacyNotice.trim() || null,
        minGroupSize: Number(f.minGroupSize) || 5, retentionMonths: f.retentionMonths ? Number(f.retentionMonths) : null,
      });
      notify('Configuração salva.', 'success');
      onSaved();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar.'));
    } finally {
      setSaving(false);
    }
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Configurar aplicação</DialogTitle><DialogDescription>Mudanças nas regras de privacidade (aviso, grupo mínimo, retenção) exigem nova validação do DPO no rascunho.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="cs-title">Título do censo *</Label><Input id="cs-title" maxLength={200} value={f.title} onChange={set('title')} /></div>
          <div>
            <Label htmlFor="cs-year">Ano de referência</Label><Input id="cs-year" type="number" min={2000} max={2100} value={f.referenceYear} onChange={set('referenceYear')} />
            {Number(f.referenceYear) !== census.referenceYear && <p className="mt-1 text-xs text-amber-800">As respostas, os planos de ação e as evidências deste censo passam para {f.referenceYear || '—'}.</p>}
          </div>
          <div><Label htmlFor="cs-unit">Unidade operacional</Label><Input id="cs-unit" maxLength={150} value={f.unitName} onChange={set('unitName')} /></div>
          <div><Label htmlFor="cs-start">Data de início</Label><Input id="cs-start" type="date" value={f.startsAt} onChange={set('startsAt')} /></div>
          <div><Label htmlFor="cs-end">Data de encerramento</Label><Input id="cs-end" type="date" value={f.endsAt} onChange={set('endsAt')} /></div>
          <div><Label htmlFor="cs-elig">Colaboradores elegíveis</Label><Input id="cs-elig" type="number" min={1} value={f.eligibleCount} onChange={set('eligibleCount')} /></div>
          <div><Label htmlFor="cs-k">Grupo mínimo exibido (≥ 5)</Label><Input id="cs-k" type="number" min={5} max={100} value={f.minGroupSize} onChange={set('minGroupSize')} /></div>
          <div><Label htmlFor="cs-ret">Retenção das respostas (meses após encerrar)</Label><Input id="cs-ret" type="number" min={1} max={120} placeholder="sem descarte automático" value={f.retentionMonths} onChange={set('retentionMonths')} /></div>
          <div className="sm:col-span-2"><Label htmlFor="cs-desc">Descrição e orientações aos participantes</Label><textarea id="cs-desc" rows={3} maxLength={5000} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={f.description} onChange={set('description')} /></div>
          <div className="sm:col-span-2"><Label htmlFor="cs-priv">Aviso de privacidade (vazio = texto padrão)</Label><textarea id="cs-priv" rows={4} maxLength={5000} placeholder={census.defaultPrivacyNotice} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={f.privacyNotice} onChange={set('privacyNotice')} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={saving || f.title.trim().length < 3} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Validação do tratamento de dados sensíveis pelo encarregado (DPO): obrigatória para publicar. */
function DpoDialog({ census, onClose, onSaved }: { census: CensusDetail; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: census.dpoName ?? '', role: census.dpoRole ?? '', notes: census.dpoNotes ?? '' });
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      await api.post(`/censo/censuses/${census.id}/dpo`, { name: f.name.trim(), role: f.role.trim() || null, notes: f.notes.trim() || null });
      notify('Validação do DPO registrada.', 'success');
      onSaved();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível registrar.'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Validação do encarregado de dados (DPO)</DialogTitle><DialogDescription>O censo trata dados pessoais sensíveis. Confira as medidas abaixo antes de registrar a validação desta versão ({census.version}).</DialogDescription></DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Sem nome, CPF, matrícula, telefone ou e-mail; respostas sem ligação com o cadastro, o aparelho ou o IP (só o dia do envio).</li>
          <li>Todas as perguntas pessoais aceitam &quot;Prefiro não responder&quot;; participação voluntária.</li>
          <li>Resultados só consolidados; grupos com menos de {census.minGroupSize} pessoas ocultos, com supressão complementar; sem exportação de respostas individuais.</li>
          <li>Retenção: {census.retentionMonths ? `respostas individuais descartadas ${census.retentionMonths} mês(es) após o encerramento (o consolidado fica)` : 'sem descarte automático configurado (é possível descartar manualmente após encerrar)'}.</li>
          <li>Acesso restrito a gestores e administradores da empresa.</li>
        </ul>
        <div className="rounded-md border bg-slate-50 p-3 text-xs text-slate-700"><p className="mb-1 font-semibold">Aviso de privacidade exibido ao participante</p>{census.privacyNotice || census.defaultPrivacyNotice}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor="dpo-name">Encarregado (DPO) *</Label><Input id="dpo-name" maxLength={150} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><Label htmlFor="dpo-role">Cargo / função</Label><Input id="dpo-role" maxLength={150} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label htmlFor="dpo-notes">Observações / parecer</Label><textarea id="dpo-notes" rows={3} maxLength={3000} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={saving || f.name.trim().length < 3} onClick={() => void save()}>{saving ? 'Salvando…' : 'Registrar validação'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ViewQuestions({ census, onClose }: { census: CensusDetail; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Questionário aplicado — {census.title}</DialogTitle><DialogDescription>Versão {census.version}{census.versions.length ? ` · versões guardadas: ${census.versions.map((v) => `${v.version} (${dayBr(v.createdAt)})`).join(', ')}` : ''}. Perguntas de um censo aplicado não mudam: duplique para uma nova aplicação.</DialogDescription></DialogHeader>
        <ol className="space-y-2 text-sm">
          {census.questions.map((q) => (
            <li key={q.externalId} className="rounded-md border p-2">
              <p><span className="mr-2 font-mono text-xs text-slate-500">{q.externalId}</span>{q.text}</p>
              <p className="text-xs text-slate-500">{q.section} · {QUESTION_TYPES[q.type]}{q.required ? ' · obrigatória' : ''}{q.indicator ? ` · ${q.indicator}` : ''}</p>
              {q.options.length > 0 && <p className="text-xs text-slate-600">{q.options.join(' · ')}</p>}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

/** O que falta para esta aplicação andar (aparece em destaque no cartão). */
function nextStep(c: Census): string {
  if (c.status === 'DRAFT') {
    if (!c.questions) return 'cadastrar as perguntas (botão Perguntas).';
    return c.dpoValid ? 'publicar para abrir o link de respostas.' : 'registrar a validação do DPO para poder publicar.';
  }
  if (c.status === 'PUBLISHED') {
    if (!c.eligibleCount) return 'informar o total de elegíveis em Configurar, para medir a participação.';
    return c.responses ? 'acompanhar a participação e encerrar no prazo.' : 'divulgar o link ou o QR Code (botão Divulgar).';
  }
  return c.validatedAt ? 'gerar o relatório em Relatórios e evidências.' : 'registrar a análise e a validação da gestão em Relatórios e evidências.';
}

/** Questionários do censo: criar, importar CSV, configurar, validar com o DPO, publicar, divulgar, encerrar, reabrir, duplicar. */
export function CensusSurveys({ censuses, year, reload, go }: CensusTabProps) {
  const [editor, setEditor] = useState<{ mode: 'import' | 'create' | 'edit'; census?: CensusDetail } | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'settings' | 'dpo' | 'view' | 'share'; census: CensusDetail } | null>(null);

  async function open(c: Census, kind: 'settings' | 'dpo' | 'view' | 'share' | 'edit') {
    try {
      const { data } = await api.get<CensusDetail>(`/censo/censuses/${c.id}`);
      if (kind === 'edit') setEditor({ mode: 'edit', census: data });
      else setDialog({ kind, census: data });
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível abrir o censo.'));
    }
  }

  async function act(c: Census, action: 'publish' | 'close' | 'reopen' | 'duplicate' | 'purge') {
    const confirms: Partial<Record<typeof action, { title: string; message: string; label: string; danger?: boolean }>> = {
      publish: { title: `Publicar "${c.title}"?`, message: 'O link público passa a receber respostas anônimas. As perguntas não poderão mais ser alteradas nesta aplicação.', label: 'Publicar' },
      close: { title: `Encerrar "${c.title}"?`, message: 'O link deixa de receber respostas e o consolidado é guardado no histórico.', label: 'Encerrar' },
      purge: { title: 'Descartar as respostas individuais?', message: 'Fica guardado só o consolidado (com supressão). Não tem como desfazer.', label: 'Descartar respostas', danger: true },
    };
    const conf = confirms[action];
    if (conf && !(await confirmAction({ title: conf.title, message: conf.message, confirmLabel: conf.label, danger: conf.danger }))) return;
    try {
      const { data } = await api.post<{ suggestionsCreated?: number }>(`/censo/censuses/${c.id}/${action}`);
      notify({ publish: 'Censo publicado.', close: `Censo encerrado.${data?.suggestionsCreated ? ` ${nOf(data.suggestionsCreated, 'sugestão de plano de ação gerada', 'sugestões de plano de ação geradas')}: aprove em Planos de ação.` : ''}`, reopen: 'Censo reaberto.', duplicate: 'Cópia criada em rascunho.', purge: 'Respostas individuais descartadas.' }[action], 'success');
      await reload();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível concluir.'));
    }
  }

  async function remove(c: Census) {
    if (!(await confirmAction({ title: `Excluir "${c.title}"?`, message: c.responses ? `As ${c.responses} respostas e o consolidado desta aplicação serão excluídos e deixam de compor o histórico.` : 'Não tem como desfazer.', confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/censo/censuses/${c.id}`); notify('Censo excluído.', 'success'); await reload(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  async function createTemplate() {
    if (!(await confirmAction({ title: `Cadastrar "${DEFAULT_TITLE}"?`, message: 'Cria um rascunho com as 12 perguntas do questionário da VISTEC (textos e alternativas do arquivo original), para revisão, validação do DPO e publicação.', confirmLabel: 'Cadastrar rascunho' }))) return;
    try {
      const { data } = await api.post<{ id: string; questions: number }>('/censo/template/vistec-2027');
      notify(`Rascunho criado com ${data.questions} perguntas.`, 'success');
      await reload();
      go({ censo: data.id, ano: '' });
    } catch (e) { notify(apiErrorMessage(e, 'Não foi possível cadastrar o modelo.')); }
  }

  const done = async (id?: string) => { setEditor(null); setDialog(null); await reload(); if (id) go({ censo: id, ano: '' }); };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">Cada aplicação guarda o questionário usado. Publicar exige a validação do encarregado de dados (DPO).</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setEditor({ mode: 'create' })}><Plus className="mr-1.5 h-4 w-4" />Criar questionário</Button>
          <Button variant="outline" onClick={() => setEditor({ mode: 'import' })}><FileUp className="mr-1.5 h-4 w-4" />Importar CSV</Button>
          <Button variant="outline" onClick={downloadCensusTemplate}><Download className="mr-1.5 h-4 w-4" />Baixar modelo CSV</Button>
        </div>
      </div>
      {!censuses.some((c) => c.title === DEFAULT_TITLE) && (
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <p>Questionário inicial disponível: <strong>{DEFAULT_TITLE}</strong> (12 perguntas do arquivo da VISTEC).</p>
          <Button size="sm" onClick={() => void createTemplate()}>Cadastrar modelo em rascunho</Button>
        </div>
      )}
      {!censuses.length && <p className="rounded-md border border-dashed p-4 text-center text-sm text-slate-500">Nenhum censo {year ? `em ${year}` : 'cadastrado'}. Cadastre o modelo VISTEC acima, importe um CSV ou crie o questionário do zero.</p>}
      {censuses.map((c) => (
        <Card key={c.id} className="shadow-sm">
          <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900">{c.title}</p>
                <span className={`rounded-md border px-2 py-0.5 text-xs ${CENSUS_STATUS[c.status]?.badge}`}>{CENSUS_STATUS[c.status]?.label}</span>
                <span className="text-xs text-slate-500">versão {c.version}</span>
                {c.status === 'DRAFT' && (c.dpoValid ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><ShieldCheck className="h-3.5 w-3.5" />DPO validou</span> : <span className="text-xs text-amber-700">aguarda validação do DPO</span>)}
              </div>
              <p className="text-xs text-slate-600">
                {c.referenceYear}{c.unitName ? ` · ${c.unitName}` : ''} · {nOf(c.questions, 'pergunta', 'perguntas')} · {nOf(c.responses, 'resposta', 'respostas')}{c.eligibleCount ? ` · ${c.eligibleCount} elegíveis` : ''} · {c.startsAt ? `de ${dayBr(c.startsAt)} ` : ''}{c.endsAt ? `até ${dayBr(endDay(c.endsAt))}` : 'sem prazo'}
              </p>
              {c.responsesPurgedAt && <p className="text-xs text-slate-500">Respostas individuais descartadas em {dayBr(c.responsesPurgedAt)}; consolidado guardado.</p>}
              {c.status !== 'DRAFT' && c.eligibleCount ? (
                <div className="flex max-w-sm items-center gap-2 pt-1" title="Respostas ÷ colaboradores elegíveis (estimativa)">
                  <div className="h-2 flex-1 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-600" style={{ width: `${Math.min(100, Math.round((c.responses / c.eligibleCount) * 100))}%` }} /></div>
                  <span className="text-xs tabular-nums text-slate-600">{Math.round((c.responses / c.eligibleCount) * 100)}% de participação</span>
                </div>
              ) : null}
              <p className="text-xs font-medium text-sky-800">Próximo passo: {nextStep(c)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {c.status === 'DRAFT' && <Button size="sm" variant="outline" onClick={() => void open(c, 'edit')}><ListChecks className="mr-1.5 h-4 w-4" />Perguntas</Button>}
              {c.status !== 'DRAFT' && <Button size="sm" variant="outline" onClick={() => void open(c, 'view')}><ListChecks className="mr-1.5 h-4 w-4" />Questionário</Button>}
              <Button size="sm" variant="outline" onClick={() => void open(c, 'settings')}><Pencil className="mr-1.5 h-4 w-4" />Configurar</Button>
              {c.status === 'DRAFT' && <Button size="sm" variant="outline" onClick={() => void open(c, 'dpo')}><ShieldCheck className="mr-1.5 h-4 w-4" />Validação do DPO</Button>}
              {c.status === 'DRAFT' && <Button size="sm" disabled={!c.dpoValid || !c.questions} title={c.dpoValid ? undefined : 'Registre a validação do DPO antes'} onClick={() => void act(c, 'publish')}>Publicar</Button>}
              {c.status === 'PUBLISHED' && <Button size="sm" onClick={() => void open(c, 'share')}><Megaphone className="mr-1.5 h-4 w-4" />Divulgar</Button>}
              {c.status === 'PUBLISHED' && <Button size="sm" variant="outline" onClick={() => void act(c, 'close')}>Encerrar</Button>}
              {c.status === 'CLOSED' && !c.responsesPurgedAt && <Button size="sm" variant="outline" onClick={() => void act(c, 'reopen')}>Reabrir</Button>}
              {c.status === 'CLOSED' && !c.responsesPurgedAt && c.responses > 0 && <Button size="sm" variant="outline" onClick={() => void act(c, 'purge')}>Descartar respostas</Button>}
              <Button size="sm" variant="ghost" title="Duplicar (nova aplicação em rascunho)" aria-label={`Duplicar ${c.title}`} onClick={() => void act(c, 'duplicate')}><Copy className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" className="text-rose-700" title="Excluir" aria-label={`Excluir ${c.title}`} onClick={() => void remove(c)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      ))}
      {editor && <CensusQuestionsDialog mode={editor.mode} year={year ?? thisYear()} existing={editor.census} censuses={censuses} onClose={() => setEditor(null)} onSaved={(id) => void done(id)} />}
      {dialog?.kind === 'settings' && <SettingsDialog census={dialog.census} onClose={() => setDialog(null)} onSaved={() => void done()} />}
      {dialog?.kind === 'dpo' && <DpoDialog census={dialog.census} onClose={() => setDialog(null)} onSaved={() => void done()} />}
      {dialog?.kind === 'view' && <ViewQuestions census={dialog.census} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'share' && <CommunicationDialog census={dialog.census} onClose={() => setDialog(null)} />}
    </div>
  );
}
