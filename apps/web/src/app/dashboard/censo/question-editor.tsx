'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileUp, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { endDay } from '@/lib/esg';
import { apiErrorMessage } from '@/lib/types';
import { downloadCsv } from '@/lib/csv';
import {
  DEFAULT_TITLE, PREFER_NOT, QUESTION_TYPES, TEMPLATE_ROWS, draftProblems, newUid, parseCensusCsv, readCsvText, splitOptions,
  type Census, type CensusDetail, type DraftQuestion, type ImportIssue, type QuestionType,
} from '@/lib/census';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { nOf } from '@/lib/utils';

export const downloadCensusTemplate = () => downloadCsv('modelo-censo-diversidade.csv', TEMPLATE_ROWS);

function QuestionRow({ q, index, total, onChange, onMove, onRemove }: { q: DraftQuestion; index: number; total: number; onChange: (p: Partial<DraftQuestion>) => void; onMove: (d: number) => void; onRemove: () => void }) {
  const [optText, setOptText] = useState(q.options.join('|'));
  return (
    <li className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-500">{index + 1}.</span>
        <Input aria-label="pergunta_id" className="h-8 w-28 font-mono text-xs" maxLength={40} value={q.externalId} onChange={(e) => onChange({ externalId: e.target.value })} />
        <Input aria-label="Seção" className="h-8 w-44 text-xs" maxLength={120} value={q.section} onChange={(e) => onChange({ section: e.target.value })} />
        <select aria-label="Tipo" className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs" value={q.type} onChange={(e) => onChange({ type: e.target.value as QuestionType })}>
          {Object.entries(QUESTION_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {q.line && <span className="text-xs text-slate-400">linha {q.line}</span>}
        <div className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Subir"><ArrowUp className="h-4 w-4" /></Button>
          <Button type="button" size="sm" variant="ghost" disabled={index === total - 1} onClick={() => onMove(1)} aria-label="Descer"><ArrowDown className="h-4 w-4" /></Button>
          <Button type="button" size="sm" variant="ghost" className="text-rose-700" onClick={onRemove} aria-label="Excluir pergunta"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <textarea aria-label="Texto da pergunta" rows={2} maxLength={1000} className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm" value={q.text} onChange={(e) => onChange({ text: e.target.value })} />
      {q.type !== 'TEXTO' && (
        <label className="block text-xs text-slate-600">Alternativas (separadas por |)
          <Input className="h-8 text-xs" value={optText} onChange={(e) => { setOptText(e.target.value); onChange({ options: splitOptions(e.target.value) }); }} />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <label className="flex items-center gap-1">Indicador
          <Input className="h-7 w-48 text-xs" maxLength={120} value={q.indicator ?? ''} onChange={(e) => onChange({ indicator: e.target.value || null })} />
        </label>
        {q.type !== 'TEXTO' && <label className="flex items-center gap-1"><input type="checkbox" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} />Obrigatória (vale &quot;{PREFER_NOT}&quot;)</label>}
        {q.type !== 'TEXTO' && !q.options.some((o) => o.toLowerCase().startsWith('prefiro n')) && <span className="text-amber-700">&quot;{PREFER_NOT}&quot; será acrescentada.</span>}
      </div>
    </li>
  );
}

/**
 * Perguntas do censo: importar CSV, criar do zero ou alterar um rascunho. Prévia com edição, ordem, inclusão,
 * exclusão, erros e duplicidades; nada é gravado antes de confirmar.
 */
export function CensusQuestionsDialog({ mode, year, existing, censuses, onClose, onSaved }: {
  mode: 'import' | 'create' | 'edit'; year: number; existing?: CensusDetail; censuses: Census[]; onClose: () => void; onSaved: (id: string) => void;
}) {
  const fromExisting = (existing?.questions ?? []).map((q) => ({ ...q, uid: newUid(), line: null }));
  const [questions, setQuestions] = useState<DraftQuestion[]>(fromExisting);
  const [fileIssues, setFileIssues] = useState<ImportIssue[]>([]);
  const [warnings, setWarnings] = useState<ImportIssue[]>([]);
  const [loaded, setLoaded] = useState(mode !== 'import');
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState(existing?.title ?? (mode === 'import' ? DEFAULT_TITLE : ''));
  const [refYear, setRefYear] = useState(existing?.referenceYear ?? year);
  const [saving, setSaving] = useState(false);

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > 1024 * 1024) { notify('O arquivo precisa ter até 1 MB.'); return; }
    if (!/\.(csv|txt)$/i.test(file.name)) { notify('Escolha um arquivo .csv.'); return; }
    try {
      const r = parseCensusCsv(await readCsvText(file));
      setQuestions(r.questions);
      setFileIssues(r.errors);
      setWarnings(r.warnings);
      setLoaded(true);
    } catch {
      notify('Não foi possível ler o arquivo.');
    }
  }

  const edit = (uid: string, patch: Partial<DraftQuestion>) => {
    const line = questions.find((q) => q.uid === uid)?.line;
    setQuestions((list) => list.map((q) => (q.uid === uid ? { ...q, ...patch } : q)));
    if (line) setFileIssues((list) => list.filter((i) => i.line !== line));
  };
  const move = (uid: string, d: number) => setQuestions((list) => {
    const i = list.findIndex((q) => q.uid === uid);
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const remove = (uid: string) => {
    const line = questions.find((q) => q.uid === uid)?.line;
    setQuestions((list) => list.filter((q) => q.uid !== uid));
    if (line) setFileIssues((list) => list.filter((i) => i.line !== line));
  };
  const add = () => {
    const taken = new Set(questions.map((q) => q.externalId));
    let n = questions.length + 1;
    while (taken.has(`P${String(n).padStart(2, '0')}`)) n++;
    setQuestions((list) => [...list, { uid: newUid(), line: null, externalId: `P${String(n).padStart(2, '0')}`, section: list[list.length - 1]?.section ?? 'Geral', order: 0, text: '', type: 'UNICA', options: [], required: false, indicator: null }]);
  };

  const problems = [...fileIssues, ...draftProblems(questions)];
  const sameTitle = mode !== 'edit' && censuses.find((c) => c.referenceYear === refYear && c.title.trim().toLowerCase() === title.trim().toLowerCase());

  async function save() {
    if (title.trim().length < 3) { notify('Informe o título do censo.'); return; }
    if (mode === 'edit' && !(await confirmAction({ title: 'Substituir as perguntas do rascunho?', message: 'A lista atual de perguntas será trocada por esta. A validação do encarregado de dados (DPO) precisa ser feita de novo.', confirmLabel: 'Substituir' }))) return;
    setSaving(true);
    try {
      const base = existing
        ? { title: title.trim(), description: existing.description, referenceYear: existing.referenceYear, unitName: existing.unitName, startsAt: existing.startsAt?.slice(0, 10) ?? null, endsAt: endDay(existing.endsAt) || null, eligibleCount: existing.eligibleCount, privacyNotice: existing.privacyNotice, minGroupSize: existing.minGroupSize, retentionMonths: existing.retentionMonths }
        : { title: title.trim(), referenceYear: refYear };
      const { data } = await api.post<{ id: string; questions: number }>('/censo/censuses', {
        ...base, censusId: existing?.id, confirmReplace: !!existing, source: mode === 'import' ? 'csv' : 'manual',
        questions: questions.map((q, i) => ({ externalId: q.externalId.trim(), section: q.section.trim() || 'Geral', order: i + 1, text: q.text.trim(), type: q.type, options: q.type === 'TEXTO' ? [] : q.options, required: q.type !== 'TEXTO' && q.required, indicator: q.indicator })),
      });
      notify(`${nOf(data.questions, 'pergunta salva', 'perguntas salvas')} em rascunho.`, 'success');
      onSaved(data.id);
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar.'));
    } finally {
      setSaving(false);
    }
  }

  const sections = [...new Set(questions.map((q) => q.section))];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{mode === 'import' ? 'Importar questionário (CSV)' : mode === 'create' ? 'Criar questionário' : `Perguntas — ${existing?.title}`}</DialogTitle>
          <DialogDescription>Colunas: pergunta_id; secao; ordem; pergunta; tipo; opcoes; obrigatoria; indicador. Alternativas separadas por |. Sem gabarito nem nota: é um levantamento de perfil e percepção.</DialogDescription>
        </DialogHeader>
        {!loaded ? (
          <div className="space-y-3">
            <label className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-10 text-center text-sm ${dragging ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300'}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); void load(e.dataTransfer.files?.[0]); }}>
              <FileUp className="h-8 w-8 text-slate-400" />
              <span><strong>Escolha</strong> ou arraste o arquivo CSV aqui</span>
              <span className="text-xs text-slate-500">UTF-8 (com ou sem BOM), separado por ponto e vírgula · até 1 MB</span>
              <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <Button type="button" variant="outline" onClick={downloadCensusTemplate}><Download className="mr-1.5 h-4 w-4" />Baixar modelo CSV</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <div><Label htmlFor="cq-title">Título do censo *</Label><Input id="cq-title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} disabled={mode === 'edit'} /></div>
              <div><Label htmlFor="cq-year">Ano</Label><Input id="cq-year" type="number" min={2000} max={2100} value={refYear} disabled={!!existing} onChange={(e) => setRefYear(Number(e.target.value))} /></div>
            </div>
            {sameTitle && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">Já existe &quot;{sameTitle.title}&quot; em {refYear}. Mude o título ou edite as perguntas do rascunho existente (evita duplicar).</p>}
            <div className="grid gap-2 rounded-lg border bg-slate-50 p-3 text-sm sm:grid-cols-3">
              <p><strong>{questions.length}</strong> {questions.length === 1 ? 'pergunta' : 'perguntas'}</p>
              <p><strong>{sections.length}</strong> {sections.length === 1 ? 'seção' : 'seções'}</p>
              <p className={problems.length ? 'text-rose-700' : 'text-emerald-700'}><strong>{problems.length}</strong> {problems.length === 1 ? 'erro' : 'erros'} a corrigir</p>
            </div>
            {problems.length > 0 && <ul role="alert" className="max-h-40 list-disc overflow-y-auto rounded-md border border-rose-200 bg-rose-50 py-2 pl-6 pr-2 text-xs text-rose-800">{problems.map((p, i) => <li key={i}>{p.line ? `Linha ${p.line}: ` : ''}{p.message}</li>)}</ul>}
            {warnings.length > 0 && <ul className="max-h-32 list-disc overflow-y-auto rounded-md border border-amber-200 bg-amber-50 py-2 pl-6 pr-2 text-xs text-amber-900">{warnings.map((w, i) => <li key={i}>{w.line ? `Linha ${w.line}: ` : ''}{w.message}</li>)}</ul>}
            <ol className="space-y-2">
              {questions.map((q, i) => <QuestionRow key={q.uid} q={q} index={i} total={questions.length} onChange={(p) => edit(q.uid, p)} onMove={(d) => move(q.uid, d)} onRemove={() => remove(q.uid)} />)}
            </ol>
            <Button type="button" size="sm" variant="outline" onClick={add}><Plus className="mr-1 h-4 w-4" />Adicionar pergunta</Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          {mode === 'import' && loaded && <Button variant="outline" onClick={() => { setLoaded(false); setQuestions([]); setFileIssues([]); setWarnings([]); }}>Trocar arquivo</Button>}
          {loaded && <Button disabled={saving || problems.length > 0 || !!sameTitle || title.trim().length < 3} onClick={() => void save()}>{saving ? 'Salvando…' : mode === 'edit' ? 'Salvar perguntas' : 'Confirmar e salvar como rascunho'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
