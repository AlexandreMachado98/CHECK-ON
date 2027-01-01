'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronRight, Download, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import type { EsgSurvey } from '@/lib/esg';
import { nOf } from '@/lib/utils';

interface Response {
  id: string; surveyId: string; surveyVersion: number; groupName: string; unitName: string | null; respondentName: string | null; respondentContact: string | null;
  suggestions: string | null; newTopics: string | null; submittedAt: string; survey: { title: string; anonymous: boolean };
  answers: { id: string; questionId?: string | null; topicCode: string; topicName: string; impact: number | null; financial: number | null; justification: string | null }[];
}

/** Nota de 1 a 5 (NA em cinza). */
function Grade({ v }: { v: number | null }) {
  if (v == null) return <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-500">NA</span>;
  // Tom único que escurece com a nota: nota alta = tema mais relevante (não é bom nem ruim).
  const color = ['bg-sky-50 text-sky-700', 'bg-sky-100 text-sky-800', 'bg-sky-200 text-sky-900', 'bg-sky-300 text-sky-950', 'bg-sky-500 text-white'][Math.min(5, Math.max(1, Math.round(v))) - 1];
  return <span className={`inline-block min-w-6 rounded px-1.5 font-semibold ${color}`}>{v}</span>;
}

/** Respostas recebidas (só no portal, para gestor e administrador; a página pública nunca mostra respostas). */
export function EsgResponses({ year }: { year: number }) {
  const params = useSearchParams();
  const [surveyId, setSurveyId] = useState(params.get('questionario') ?? '');
  const [surveys, setSurveys] = useState<EsgSurvey[]>([]);
  const [rows, setRows] = useState<Response[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState('');
  const [onlyComments, setOnlyComments] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);

  const load = useCallback(() => Promise.all([
    api.get<EsgSurvey[]>('/esg/surveys', { params: { year } }),
    api.get<Response[]>('/esg/responses', { params: { year, ...(surveyId ? { surveyId } : {}) } }),
  ]).then(([s, r]) => { setSurveys(s.data); setRows(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar as respostas.')))
    .finally(() => setLoading(false)), [year, surveyId]);
  useEffect(() => { void load(); }, [load]);

  const hasComment = (r: Response) => !!(r.suggestions || r.newTopics || r.answers.some((a) => a.justification));
  const byGroup = [...rows.reduce((m, r) => m.set(r.groupName, (m.get(r.groupName) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const q = query.trim().toLowerCase();
  const filtered = rows.filter((r) => (!group || r.groupName === group) && (!onlyComments || hasComment(r))
    && (!q || [r.id, r.respondentName, r.respondentContact, r.unitName, r.suggestions, r.newTopics, ...r.answers.map((a) => a.justification)].some((v) => v?.toLowerCase().includes(q))));
  const shown = filtered.slice(0, limit);
  const withComments = rows.filter(hasComment).length;
  const allOpen = shown.length > 0 && shown.every((r) => open.has(r.id));
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  function exportCsv() {
    const rows = filtered;
    const survey = surveys.find((s) => s.id === surveyId);
    void downloadSheet('Respostas da materialidade', `respostas-materialidade-${year}${survey ? `-${survey.title.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase().slice(0, 40)}` : ''}.xlsx`, [
      ['identificador', 'data_hora', 'questionario', 'versao', 'publico', 'unidade', 'nome', 'contato', 'codigo_tema', 'tema', 'impacto', 'financeira', 'justificativa', 'sugestoes', 'novos_temas'],
      ...rows.flatMap((r) => r.answers.map((a) => [r.id, new Date(r.submittedAt).toLocaleString('pt-BR'), r.survey.title, String(r.surveyVersion), r.groupName, r.unitName ?? '', r.respondentName ?? '', r.respondentContact ?? '', a.topicCode, a.topicName, a.impact == null ? 'NA' : String(a.impact), a.financial == null ? 'NA' : String(a.financial), a.justification ?? '', r.suggestions ?? '', r.newTopics ?? ''].map(csvSafe))),
    ]);
  }

  async function remove(r: Response) {
    if (!(await confirmAction({ title: 'Excluir esta resposta?', message: `Resposta de ${r.groupName} em ${new Date(r.submittedAt).toLocaleString('pt-BR')}. Use só para envio indevido (teste, spam). As médias e a matriz são recalculadas sem ela. Fica registrado no histórico.`, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/esg/responses/${r.id}`); notify('Resposta excluída.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          <select className="h-9 max-w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={surveyId} onChange={(e) => { setSurveyId(e.target.value); setGroup(''); setLimit(30); }} aria-label="Questionário">
            <option value="">Todos os questionários de {year}</option>
            {surveys.map((s) => <option key={s.id} value={s.id}>{s.title}{s.responses ? ` (${s.responses})` : ''}</option>)}
          </select>
          <Input className="h-9 w-56" placeholder="Buscar nome, identificador, comentário" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(30); }} aria-label="Buscar nas respostas" />
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={onlyComments} onChange={(e) => setOnlyComments(e.target.checked)} />Só com comentários ({withComments})</label>
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={!filtered.length}><Download className="mr-1.5 h-4 w-4" />Exportar {filtered.length !== rows.length ? nOf(filtered.length, 'filtrada', 'filtradas') : 'respostas'} (Excel)</Button>
      </div>
      {byGroup.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" onClick={() => setGroup('')} className={`rounded-md border px-2 py-1 ${!group ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>Todos ({rows.length})</button>
          {byGroup.map(([name, n]) => <button key={name} type="button" onClick={() => setGroup(group === name ? '' : name)} className={`rounded-md border px-2 py-1 ${group === name ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>{name} ({n})</button>)}
        </div>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <p>{filtered.length === rows.length ? nOf(rows.length, 'resposta', 'respostas') : `${filtered.length} de ${nOf(rows.length, 'resposta', 'respostas')}`}. NA = não tem conhecimento suficiente (fica fora das médias).</p>
          {shown.length > 0 && <button type="button" className="text-xs underline" onClick={() => setOpen(allOpen ? new Set() : new Set(shown.map((r) => r.id)))}>{allOpen ? 'Recolher todas' : 'Abrir todas'}</button>}
        </div>
      )}
      {!loading && !rows.length && !error && (
        <p className="rounded-md border border-dashed p-4 text-center text-sm text-slate-500">Nenhuma resposta {surveyId ? 'neste questionário' : `em ${year}`}. Publique um questionário e envie o link ou o QR Code aos públicos em <a className="underline" href={`?ano=${year}&aba=questionarios`}>Questionários</a>.</p>
      )}
      {rows.length > 0 && !filtered.length && <p className="text-sm text-slate-500">Nenhuma resposta com esses filtros.</p>}
      {shown.map((r) => {
        const isOpen = open.has(r.id);
        const na = r.answers.filter((a) => a.impact == null && a.financial == null).length;
        return (
          <Card key={r.id} className="shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={() => toggle(r.id)} aria-expanded={isOpen}>
                  <ChevronRight className={`mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{r.groupName}</span>
                      <span className="text-sm text-slate-500">{new Date(r.submittedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                      {r.suggestions && <span className="rounded border border-sky-200 bg-sky-50 px-1.5 text-xs text-sky-800">sugestão</span>}
                      {r.newTopics && <span className="rounded border border-violet-200 bg-violet-50 px-1.5 text-xs text-violet-800">novo tema</span>}
                    </span>
                    <span className="block text-xs text-slate-600">{r.survey.title} (versão {r.surveyVersion}) · identificador {r.id.slice(0, 8).toUpperCase()}{r.unitName ? ` · ${r.unitName}` : ''}{r.respondentName ? ` · ${r.respondentName}${r.respondentContact ? ` (${r.respondentContact})` : ''}` : ' · anônimo'} · {r.answers.some((a) => a.questionId) ? nOf(r.answers.length, 'pergunta', 'perguntas') : nOf(r.answers.length, 'tema', 'temas')}{na ? ` · ${na} NA` : ''}</span>
                  </span>
                </button>
                <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void remove(r)} aria-label="Excluir resposta" title="Excluir (envio indevido)"><Trash2 className="h-4 w-4" /></Button>
              </div>
              {isOpen && (
                <div className="mt-3 space-y-2 border-t pt-3 text-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1 pr-3">{r.answers.some((a) => a.questionId) ? 'Pergunta / tema' : 'Tema'}</th><th className="py-1 pr-3 text-center">Impacto</th><th className="py-1 pr-3 text-center">Financeira</th><th className="py-1">Justificativa</th></tr></thead>
                      <tbody className="divide-y">
                        {r.answers.map((a) => (
                          <tr key={a.id}>
                            <td className="py-1.5 pr-3">{a.topicCode && <span className="mr-1 font-mono text-xs text-slate-500">{a.topicCode}</span>}{a.topicName}</td>
                            <td className="py-1.5 pr-3 text-center"><Grade v={a.impact} /></td>
                            <td className="py-1.5 pr-3 text-center"><Grade v={a.financial} /></td>
                            <td className="py-1.5 text-slate-600">{a.justification ? `“${a.justification}”` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {r.suggestions && <p className="rounded-md bg-sky-50 px-3 py-2 text-slate-700"><strong>Sugestões:</strong> {r.suggestions}</p>}
                  {r.newTopics && <p className="rounded-md bg-violet-50 px-3 py-2 text-slate-700"><strong>Novos temas indicados:</strong> {r.newTopics}</p>}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
      {filtered.length > shown.length && <div className="text-center"><Button variant="outline" onClick={() => setLimit(limit + 30)}>Mostrar mais ({nOf(filtered.length - shown.length, 'restante', 'restantes')})</Button></div>}
    </div>
  );
}
