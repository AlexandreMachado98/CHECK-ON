'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileUp, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { downloadCsv } from '@/lib/csv';
import {
  DEFAULT_OPTIONS, TEMPLATE_ROWS, draftProblems, newUid, optionsText, parseOptions, parseQuestionCsv, readCsvText, splitCodes, suggestGroup,
  type Dimension, type DraftQuestion, type DraftSection, type ImportIssue,
} from '@/lib/esg-import';
import type { EsgGroup, EsgSurvey, EsgTopic } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { nOf } from '@/lib/utils';

export function downloadQuestionTemplate() {
  downloadCsv('modelo-questionario-materialidade.csv', TEMPLATE_ROWS);
}

type ImportResult = { survey: { id: string; title: string }; questions: number; created: number; updated: number; archived: number; removed: number; createdGroups: string[]; unknownCodes: string[]; pendingLinks: number; newVersion: boolean };

/** Uma pergunta na prévia: texto, códigos, dimensões, alternativas, obrigatoriedade, ordem e exclusão. */
function QuestionEditor({ q, index, total, codes, onChange, onMove, onRemove }: {
  q: DraftQuestion; index: number; total: number; codes: Set<string>;
  onChange: (patch: Partial<DraftQuestion>) => void; onMove: (delta: number) => void; onRemove: () => void;
}) {
  const [optText, setOptText] = useState(optionsText(q.options));
  const unknown = q.topicCodes.filter((c) => !codes.has(c.toUpperCase()));
  const toggleDim = (d: Dimension, on: boolean) => onChange({ dimensions: (on ? [...new Set([...q.dimensions, d])] : q.dimensions.filter((x) => x !== d)).sort() as Dimension[] });
  return (
    <li className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-500">{index + 1}.</span>
        <Input aria-label="pergunta_id" className="h-8 w-36 font-mono text-xs" maxLength={60} value={q.externalId} onChange={(e) => onChange({ externalId: e.target.value })} />
        {q.line && <span className="text-xs text-slate-400">linha {q.line}</span>}
        <div className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Subir"><ArrowUp className="h-4 w-4" /></Button>
          <Button type="button" size="sm" variant="ghost" disabled={index === total - 1} onClick={() => onMove(1)} aria-label="Descer"><ArrowDown className="h-4 w-4" /></Button>
          <Button type="button" size="sm" variant="ghost" className="text-rose-700" onClick={onRemove} aria-label="Excluir pergunta"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <textarea aria-label="Texto da pergunta" rows={2} maxLength={2000} className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm" value={q.text} onChange={(e) => onChange({ text: e.target.value })} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-slate-600">Temas (códigos, separados por |)
          <Input className="h-8 font-mono text-xs" value={q.topicCodes.join('|')} onChange={(e) => onChange({ topicCodes: splitCodes(e.target.value) })} />
        </label>
        <label className="text-xs text-slate-600">Alternativas (valor:descrição, separadas por |)
          <Input className="h-8 text-xs" value={optText} onChange={(e) => { setOptText(e.target.value); onChange({ options: parseOptions(e.target.value).value }); }} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <label className="flex items-center gap-1"><input type="checkbox" checked={q.dimensions.includes('IMPACTO')} onChange={(e) => toggleDim('IMPACTO', e.target.checked)} />Impacto</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={q.dimensions.includes('FINANCEIRA')} onChange={(e) => toggleDim('FINANCEIRA', e.target.checked)} />Financeira</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} />Obrigatória</label>
        <span className="text-slate-500">{q.options.map((o) => `${o.value} – ${o.label}`).join(' · ')}</span>
      </div>
      {!q.topicCodes.length && <p className="text-xs text-amber-700">Sem código de tema: vincule à matriz depois da importação.</p>}
      {unknown.length > 0 && <p className="text-xs text-amber-700">{unknown.length === 1 ? 'Código não cadastrado' : 'Códigos não cadastrados'} na matriz deste ano: {unknown.join(', ')}. A pergunta entra; o vínculo fica para depois.</p>}
      {q.topicCodes.length > 1 && <p className="text-xs text-sky-700">Vários temas: a gestão valida o vínculo antes de a nota entrar na média de cada tema.</p>}
    </li>
  );
}

/**
 * Importar questionário por CSV: escolher ou arrastar o arquivo, conferir e ajustar na prévia (públicos, perguntas,
 * alternativas, temas) e gravar como rascunho — novo questionário ou reimportação de um existente (com confirmação).
 */
export function QuestionImportDialog({ year, groups, topics, surveys, onClose, onImported }: {
  year: number; groups: EsgGroup[]; topics: EsgTopic[]; surveys: EsgSurvey[]; onClose: () => void; onImported: () => void;
}) {
  const [sections, setSections] = useState<DraftSection[]>([]);
  const [questions, setQuestions] = useState<DraftQuestion[]>([]);
  const [fileIssues, setFileIssues] = useState<ImportIssue[]>([]);
  const [warnings, setWarnings] = useState<ImportIssue[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [meta, setMeta] = useState({ title: '', description: '', anonymous: true, startsAt: '', endsAt: '', target: '' });
  const [saving, setSaving] = useState(false);
  const codes = new Set(topics.map((t) => t.code.trim().toUpperCase()));
  const imported = surveys.filter((s) => s.kind === 'PERGUNTAS');

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { notify('O arquivo precisa ter até 2 MB.'); return; }
    if (!/\.(csv|txt)$/i.test(file.name)) { notify('Escolha um arquivo .csv.'); return; }
    try {
      const draft = parseQuestionCsv(await readCsvText(file));
      setSections(draft.sections.map((s) => ({ ...s, groupId: suggestGroup(s.name, groups) })));
      setQuestions(draft.questions);
      setFileIssues(draft.errors);
      setWarnings(draft.warnings);
      const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const same = surveys.find((s) => s.title.trim().toLowerCase() === title.toLowerCase());
      setMeta((m) => ({ ...m, title: m.title || title.slice(0, 200), target: same?.kind === 'PERGUNTAS' ? same.id : m.target }));
      setLoaded(true);
    } catch {
      notify('Não foi possível ler o arquivo.');
    }
  }

  const editQuestion = (uid: string, patch: Partial<DraftQuestion>) => {
    const line = questions.find((q) => q.uid === uid)?.line;
    setQuestions((list) => list.map((q) => (q.uid === uid ? { ...q, ...patch } : q)));
    // Editar a pergunta resolve os erros que o arquivo apontou na linha dela.
    if (line) setFileIssues((list) => list.filter((i) => i.line !== line));
  };
  const sectionQuestions = (key: string) => questions.filter((q) => q.sectionKey === key);
  const move = (uid: string, delta: number) => setQuestions((list) => {
    const q = list.find((x) => x.uid === uid)!;
    const mine = list.filter((x) => x.sectionKey === q.sectionKey);
    const i = mine.indexOf(q);
    const j = i + delta;
    if (j < 0 || j >= mine.length) return list;
    const other = mine[j];
    return list.map((x) => (x.uid === q.uid ? other : x.uid === other.uid ? q : x));
  });
  const remove = (uid: string) => {
    const line = questions.find((q) => q.uid === uid)?.line;
    setQuestions((list) => list.filter((q) => q.uid !== uid));
    if (line) setFileIssues((list) => list.filter((i) => i.line !== line));
  };
  const add = (key: string) => {
    const taken = new Set(questions.map((q) => q.externalId));
    let n = sectionQuestions(key).length + 1;
    while (taken.has(`${key}-Q${String(n).padStart(2, '0')}`)) n++;
    setQuestions((list) => [...list, { uid: newUid(), externalId: `${key}-Q${String(n).padStart(2, '0')}`, sectionKey: key, order: 0, text: '', topicCodes: [], dimensions: ['FINANCEIRA', 'IMPACTO'], options: DEFAULT_OPTIONS, required: false, line: null }]);
  };
  const patchSection = (key: string, patch: Partial<DraftSection>) => setSections((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  const problems = [...fileIssues, ...draftProblems({ sections, questions })];
  const included = sections.filter((s) => s.include);
  const total = questions.filter((q) => included.some((s) => s.key === q.sectionKey)).length;
  const sameTitle = !meta.target && surveys.find((s) => s.title.trim().toLowerCase() === meta.title.trim().toLowerCase());
  const target = imported.find((s) => s.id === meta.target);

  async function confirm() {
    if (meta.title.trim().length < 3) { notify('Informe o nome do questionário.'); return; }
    if (target && !(await confirmAction({
      title: `Substituir as perguntas de "${target.title}"?`,
      message: target.responses
        ? `O questionário tem ${nOf(target.responses, 'resposta: ela continua guardada', 'respostas: elas continuam guardadas')} na versão ${target.version}, e o questionário passa para a versão ${target.version + 1}. Perguntas com o mesmo pergunta_id são atualizadas, sem duplicar.`
        : 'Perguntas com o mesmo pergunta_id são atualizadas; as que não estão no arquivo saem do questionário.',
      confirmLabel: 'Substituir perguntas',
    }))) return;
    setSaving(true);
    try {
      const counters = new Map<string, number>();
      const body = {
        surveyId: target?.id, confirmReplace: !!target, title: meta.title.trim(), description: meta.description.trim() || null, referenceYear: year,
        anonymous: meta.anonymous, startsAt: meta.startsAt || null, endsAt: meta.endsAt || null,
        sections: sections.map((s) => ({ key: s.key, name: s.name.trim(), focus: s.focus.trim() || null, groupId: s.groupId, include: s.include })),
        questions: questions.map((q) => {
          const n = (counters.get(q.sectionKey) ?? 0) + 1;
          counters.set(q.sectionKey, n);
          return { externalId: q.externalId.trim(), sectionKey: q.sectionKey, order: n, text: q.text.trim(), topicCodes: q.topicCodes, dimensions: q.dimensions, options: q.options, required: q.required };
        }),
      };
      const { data } = await api.post<ImportResult>('/esg/surveys/import', body);
      notify(`${data.questions} perguntas importadas em "${data.survey.title}"${data.createdGroups.length ? `; públicos cadastrados: ${data.createdGroups.join(', ')}` : ''}${data.pendingLinks ? `; ${data.pendingLinks === 1 ? '1 vínculo com a matriz aguarda' : `${data.pendingLinks} vínculos com a matriz aguardam`} validação` : ''}.`, 'success');
      onImported();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível importar.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Importar questionário por CSV ({year})</DialogTitle>
          <DialogDescription>Colunas: publico_id; publico; foco; pergunta_id; ordem; pergunta; temas_codigos; dimensoes; opcoes; obrigatoria. Use | para separar vários códigos, dimensões e alternativas.</DialogDescription>
        </DialogHeader>

        {!loaded ? (
          <div className="space-y-3">
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-10 text-center text-sm ${dragging ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300'}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void load(e.dataTransfer.files?.[0]); }}
            >
              <FileUp className="h-8 w-8 text-slate-400" />
              <span><strong>Escolha</strong> ou arraste o arquivo CSV aqui</span>
              <span className="text-xs text-slate-500">UTF-8 (com ou sem BOM), separado por ponto e vírgula ou vírgula · até 2 MB</span>
              <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <Button type="button" variant="outline" onClick={downloadQuestionTemplate}><Download className="mr-1.5 h-4 w-4" />Baixar modelo CSV</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="qi-title">Nome do questionário *</Label><Input id="qi-title" maxLength={200} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} /></div>
              <div>
                <Label htmlFor="qi-target">Destino</Label>
                <select id="qi-target" className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={meta.target} onChange={(e) => setMeta({ ...meta, target: e.target.value })}>
                  <option value="">Novo questionário (rascunho)</option>
                  {imported.map((s) => <option key={s.id} value={s.id}>Atualizar &quot;{s.title}&quot; (substitui as perguntas)</option>)}
                </select>
              </div>
              <div className="sm:col-span-2"><Label htmlFor="qi-desc">Descrição (aparece para quem responde)</Label><textarea id="qi-desc" rows={2} maxLength={3000} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} /></div>
              <div><Label htmlFor="qi-start">Início da aplicação</Label><Input id="qi-start" type="date" value={meta.startsAt} onChange={(e) => setMeta({ ...meta, startsAt: e.target.value })} /></div>
              <div><Label htmlFor="qi-end">Encerramento</Label><Input id="qi-end" type="date" value={meta.endsAt} onChange={(e) => setMeta({ ...meta, endsAt: e.target.value })} /></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={meta.anonymous} onChange={(e) => setMeta({ ...meta, anonymous: e.target.checked })} />Respostas anônimas</label>
            </div>
            {sameTitle && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">Já existe o questionário &quot;{sameTitle.title}&quot; neste ano. Mude o nome ou escolha atualizá-lo em Destino (evita duplicar).</p>}

            <div className="grid gap-2 rounded-lg border bg-slate-50 p-3 text-sm sm:grid-cols-3">
              <p><strong>{total}</strong> {total === 1 ? 'pergunta' : 'perguntas'} para importar</p>
              <p><strong>{included.length}</strong> de {nOf(sections.length, 'público marcado', 'públicos marcados')}</p>
              <p className={problems.length ? 'text-rose-700' : 'text-emerald-700'}><strong>{problems.length}</strong> {problems.length === 1 ? 'erro' : 'erros'} a corrigir</p>
            </div>
            {problems.length > 0 && (
              <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto rounded-md border border-rose-200 bg-rose-50 py-2 pl-6 pr-2 text-xs text-rose-800" role="alert">
                {problems.map((p, i) => <li key={i}>{p.line ? `Linha ${p.line}: ` : ''}{p.message}</li>)}
              </ul>
            )}
            {warnings.length > 0 && <ul className="list-disc rounded-md border border-amber-200 bg-amber-50 py-2 pl-6 pr-2 text-xs text-amber-900">{warnings.map((w, i) => <li key={i}>{w.line ? `Linha ${w.line}: ` : ''}{w.message}</li>)}</ul>}

            {sections.map((s) => {
              const list = sectionQuestions(s.key);
              const mapped = groups.find((g) => g.id === s.groupId);
              return (
                <details key={s.key} className={`rounded-lg border ${s.include ? '' : 'opacity-60'}`} open={sections.length <= 2}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
                    <input type="checkbox" checked={s.include} aria-label={`Incluir ${s.name}`} onClick={(e) => e.stopPropagation()} onChange={(e) => patchSection(s.key, { include: e.target.checked })} />
                    <span className="font-semibold">{s.name}</span>
                    <span className="font-mono text-xs text-slate-500">{s.key}</span>
                    <span className="text-xs text-slate-600">· {nOf(list.length, 'pergunta', 'perguntas')}</span>
                    {!s.include && <span className="text-xs text-slate-500">· fora desta aplicação (o cadastro do público não muda)</span>}
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs text-slate-600">Nome da seção (o participante vê este nome)
                        <Input className="h-8 text-sm" maxLength={120} value={s.name} onChange={(e) => patchSection(s.key, { name: e.target.value })} />
                      </label>
                      <label className="text-xs text-slate-600">Cadastro de parte interessada
                        <select className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={s.groupId ?? ''} onChange={(e) => patchSection(s.key, { groupId: e.target.value || null })}>
                          <option value="">Cadastrar novo público &quot;{s.name}&quot;</option>
                          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}{g.active ? '' : ' (inativo)'}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-slate-600 sm:col-span-2">Foco da avaliação
                        <Input className="h-8 text-sm" maxLength={1000} value={s.focus} onChange={(e) => patchSection(s.key, { focus: e.target.value })} />
                      </label>
                    </div>
                    {mapped && !mapped.active && <p className="text-xs text-amber-700">O cadastro &quot;{mapped.name}&quot; está inativo: ative em Partes interessadas para este público receber respostas.</p>}
                    <ol className="space-y-2">
                      {list.map((q, i) => (
                        <QuestionEditor key={q.uid} q={q} index={i} total={list.length} codes={codes} onChange={(patch) => editQuestion(q.uid, patch)} onMove={(d) => move(q.uid, d)} onRemove={() => remove(q.uid)} />
                      ))}
                    </ol>
                    <Button type="button" size="sm" variant="outline" onClick={() => add(s.key)}><Plus className="mr-1 h-4 w-4" />Adicionar pergunta</Button>
                  </div>
                </details>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          {loaded && <Button variant="outline" onClick={() => { setLoaded(false); setSections([]); setQuestions([]); setFileIssues([]); setWarnings([]); }}>Trocar arquivo</Button>}
          {loaded && <Button disabled={saving || problems.length > 0 || !!sameTitle || meta.title.trim().length < 3} onClick={() => void confirm()}>{saving ? 'Importando…' : target ? 'Reimportar' : 'Importar como rascunho'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
