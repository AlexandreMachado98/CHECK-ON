'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe, downloadCsv } from '@/lib/csv';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import type { EsgSurvey } from '@/lib/esg';

interface Response {
  id: string; surveyId: string; surveyVersion: number; groupName: string; unitName: string | null; respondentName: string | null; respondentContact: string | null;
  suggestions: string | null; newTopics: string | null; submittedAt: string; survey: { title: string; anonymous: boolean };
  answers: { id: string; questionId?: string | null; topicCode: string; topicName: string; impact: number | null; financial: number | null; justification: string | null }[];
}

/** Respostas recebidas (só no portal, para gestor e administrador; a página pública nunca mostra respostas). */
export function EsgResponses({ year }: { year: number }) {
  const params = useSearchParams();
  const [surveyId, setSurveyId] = useState(params.get('questionario') ?? '');
  const [surveys, setSurveys] = useState<EsgSurvey[]>([]);
  const [rows, setRows] = useState<Response[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => Promise.all([
    api.get<EsgSurvey[]>('/esg/surveys', { params: { year } }),
    api.get<Response[]>('/esg/responses', { params: { year, ...(surveyId ? { surveyId } : {}) } }),
  ]).then(([s, r]) => { setSurveys(s.data); setRows(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar as respostas.'))), [year, surveyId]);
  useEffect(() => { void load(); }, [load]);

  function exportCsv() {
    downloadCsv(`respostas-materialidade-${year}.csv`, [
      ['identificador', 'data_hora', 'questionario', 'versao', 'publico', 'unidade', 'nome', 'contato', 'codigo_tema', 'tema', 'impacto', 'financeira', 'justificativa', 'sugestoes', 'novos_temas'],
      ...rows.flatMap((r) => r.answers.map((a) => [r.id, new Date(r.submittedAt).toLocaleString('pt-BR'), r.survey.title, String(r.surveyVersion), r.groupName, r.unitName ?? '', r.respondentName ?? '', r.respondentContact ?? '', a.topicCode, a.topicName, a.impact == null ? 'NA' : String(a.impact), a.financial == null ? 'NA' : String(a.financial), a.justification ?? '', r.suggestions ?? '', r.newTopics ?? ''].map(csvSafe))),
    ]);
  }

  async function remove(r: Response) {
    if (!(await confirmAction({ title: 'Excluir esta resposta?', message: `Resposta de ${r.groupName} em ${new Date(r.submittedAt).toLocaleString('pt-BR')}. Use só para envio indevido (teste, spam). Fica registrado no histórico.`, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.delete(`/esg/responses/${r.id}`); notify('Resposta excluída.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível excluir.')); }
  }

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <select className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={surveyId} onChange={(e) => setSurveyId(e.target.value)} aria-label="Questionário">
          <option value="">Todos os questionários de {year}</option>
          {surveys.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download className="mr-1.5 h-4 w-4" />Exportar respostas (Excel/CSV)</Button>
      </div>
      <p className="text-sm text-slate-600">{rows.length} resposta(s). NA = não tem conhecimento suficiente (fora das médias).</p>
      {rows.map((r) => (
        <Card key={r.id} className="shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <button type="button" className="text-left" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                <p className="font-medium text-slate-900">{r.groupName} <span className="font-normal text-slate-500">· {new Date(r.submittedAt).toLocaleString('pt-BR')}</span></p>
                <p className="text-xs text-slate-600">{r.survey.title} (versão {r.surveyVersion}) · identificador {r.id.slice(0, 8).toUpperCase()}{r.unitName ? ` · ${r.unitName}` : ''}{r.respondentName ? ` · ${r.respondentName}${r.respondentContact ? ` (${r.respondentContact})` : ''}` : ' · anônimo'} · {r.answers.length} {r.answers.some((a) => a.questionId) ? 'pergunta(s)' : 'tema(s)'}</p>
              </button>
              <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void remove(r)} aria-label="Excluir resposta"><Trash2 className="h-4 w-4" /></Button>
            </div>
            {open === r.id && (
              <div className="mt-3 space-y-1 border-t pt-3 text-sm">
                {r.answers.map((a) => (
                  <p key={a.id}><span className="font-mono text-xs text-slate-500">{a.topicCode}</span> {a.topicName}: impacto <strong>{a.impact ?? 'NA'}</strong> · financeira <strong>{a.financial ?? 'NA'}</strong>{a.justification ? <span className="text-slate-600"> — “{a.justification}”</span> : null}</p>
                ))}
                {r.suggestions && <p className="text-slate-700"><strong>Sugestões:</strong> {r.suggestions}</p>}
                {r.newTopics && <p className="text-slate-700"><strong>Novos temas indicados:</strong> {r.newTopics}</p>}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
