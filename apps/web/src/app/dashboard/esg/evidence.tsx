'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { downloadEsgReportPdf, naPctOf, type EsgReport } from '@/lib/esg-pdf';
import { downloadXlsx, type XlsxValue } from '@/lib/esg-excel';
import { PILLARS, PRIORITIES, STATUS_LABELS, dayBr, isoDayBr, score, todayLocal } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InlineDate } from '@/components/inline-date';
import { ReportBar } from '@/components/report-bar';
import { Label } from '@/components/ui/label';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { nOf } from '@/lib/utils';

interface HistoryEntry { id: string; at: string; actorName: string | null; entity: string; action: string; detail: string | null }

const ANSWER_BADGE: Record<string, string> = {
  Sim: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Parcial: 'bg-amber-50 text-amber-800 border-amber-200',
  Não: 'bg-rose-50 text-rose-800 border-rose-200',
};

/** Relatórios e evidências: critérios de auditoria, validação da gestão, PDF/planilha e histórico. */
export function EsgEvidence({ year }: { year: number }) {
  const [report, setReport] = useState<EsgReport | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ responsibleName: '', responsibleRole: '', decision: '', approved: [] as string[] });
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [xlsBusy, setXlsBusy] = useState(false);
  const [topicQuery, setTopicQuery] = useState('');
  const [openValidation, setOpenValidation] = useState<string | null>(null);
  const [historyEntity, setHistoryEntity] = useState('');
  const [historyLimit, setHistoryLimit] = useState(30);

  const load = useCallback(() => Promise.all([api.get<EsgReport>('/esg/report', { params: { year } }), api.get<HistoryEntry[]>('/esg/history')])
    .then(([r, h]) => { setReport(r.data); setHistory(h.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar o relatório.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  async function validate() {
    if (!form.approved.length && !(await confirmAction({ title: 'Registrar sem temas aprovados?', message: 'Nenhum tema foi marcado como material. A validação fica registrada assim mesmo (por exemplo, para registrar que a gestão não confirmou nenhum tema), mas a matriz do relatório não terá temas aprovados.', confirmLabel: 'Registrar assim' }))) return;
    setSaving(true);
    try {
      const { data } = await api.post<{ suggestionsCreated?: number }>('/esg/validations', { referenceYear: year, responsibleName: form.responsibleName.trim(), responsibleRole: form.responsibleRole.trim() || null, decision: form.decision.trim(), approvedTopics: form.approved });
      notify(`Validação registrada.${data?.suggestionsCreated ? ` ${nOf(data.suggestionsCreated, 'sugestão de plano de ação gerada', 'sugestões de plano de ação geradas')}: aprove em Planos de ação.` : ''}`, 'success');
      setForm({ responsibleName: '', responsibleRole: '', decision: '', approved: [] });
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível registrar a validação.'));
    } finally {
      setSaving(false);
    }
  }

  const [sentAt, setSentAt] = useState(todayLocal);

  async function changeDate(kind: 'consultations', id: string, date: string) {
    try { await api.patch(`/esg/${kind}/${id}/date`, { date }); notify('Data alterada.', 'success'); void load(); } catch (e) { notify(apiErrorMessage(e, 'Não foi possível alterar a data.')); }
  }

  async function pdf() {
    if (!report) return;
    setPdfBusy(true);
    try { await downloadEsgReportPdf(report, sentAt); } catch { notify('Não foi possível gerar o PDF.'); } finally { setPdfBusy(false); }
  }

  /** Planilha Excel (.xlsx) com uma aba por assunto do relatório. */
  async function excel() {
    if (!report) return;
    setXlsBusy(true);
    const r = report;
    const n = (v: number | null | undefined): XlsxValue => (v == null ? null : v);
    const v = r.validations[0];
    try {
      await downloadXlsx(`materialidade-esg-${year}`, [
        { name: 'Resumo', rows: [
          ['Item', 'Valor'],
          ['Data de envio', isoDayBr(sentAt)],
          ['Gerado pelo sistema em', new Date(r.generatedAt).toLocaleString('pt-BR')],
          ['Organização', `${r.organization?.name ?? ''}${r.organization?.cnpj ? ` · CNPJ ${r.organization.cnpj}` : ''}`],
          ['Ano de referência', year],
          ['Período da consulta', r.period.from ? `${dayBr(r.period.from)} a ${dayBr(r.period.to)}` : 'Sem questionário publicado'],
          ['Participantes (respostas)', r.totals.responses],
          ['Públicos consultados', r.totals.groupsConsulted],
          ['Metodologia', `Escala 1 a 5; NA fora das médias; limite ${r.methodology.materialityLimit}; mínimo de ${r.methodology.minValidAnswers} válidas${r.methodology.methodology ? `; ${r.methodology.methodology}` : ''}`],
          ['Validação da gestão', v ? `${v.responsibleName}${v.responsibleRole ? ` (${v.responsibleRole})` : ''} em ${dayBr(v.validatedAt)}: ${v.decision}` : 'Não registrada'],
        ] },
        { name: 'Critérios de auditoria', rows: [['Critério', 'Resposta', 'Evidência'], ...r.criteria.map((c) => [c.question, c.answer, c.evidence])] },
        { name: 'Questionários', rows: [['Questionário', 'Tipo', 'Situação', 'Públicos', 'Perguntas', 'Respostas', 'Versão'], ...r.surveys.map((s) => [s.title, s.kind === 'PERGUNTAS' ? 'Importado (CSV)' : 'Por temas', s.status, (s.groupNames ?? []).join(', '), n(s.questions), s.responses, s.version])] },
        { name: 'Temas', rows: [
          ['Código', 'Tema', 'Pilar', 'Média impacto', 'Válidas impacto', 'NA impacto', 'Faixa impacto', 'Média financeira', 'Válidas financeira', 'NA financeira', 'Faixa financeira', 'Situação'],
          ...r.topics.map((t) => [t.code, t.name, PILLARS[t.pillar], n(t.impact.average), t.impact.valid, t.impact.na, t.impact.insufficient ? 'Dados insuficientes' : t.impact.band, n(t.financial.average), t.financial.valid, t.financial.na, t.financial.insufficient ? 'Dados insuficientes' : t.financial.band, STATUS_LABELS[t.status]]),
        ] },
        { name: 'Perguntas', rows: [
          ['Questionário', 'pergunta_id', 'Público', 'Pergunta', 'Temas (códigos)', 'Vínculo validado', 'Respostas', 'Média impacto', 'Válidas impacto', '% NA impacto', 'Média financeira', 'Válidas financeira', '% NA financeira'],
          ...(r.questions ?? []).map((q) => [q.survey, q.externalId, q.group, q.text, q.topicCodes.join('|'), q.linkValidated ? 'sim' : 'não', q.answers, n(q.impact?.average), n(q.impact?.valid), n(naPctOf(q.impact)), n(q.financial?.average), n(q.financial?.valid), n(naPctOf(q.financial))]),
        ] },
        { name: 'Públicos', rows: [['Público', 'Participantes', 'Média impacto', 'Média financeira', '% NA'], ...(r.groupComparison ?? []).map((g) => [g.group, g.respondents, n(g.impact), n(g.financial), n(g.naPct)])] },
        { name: 'Prioritários', rows: [['Código', 'Tema', 'Situação'], ...r.priorities.map((t) => [t.code, t.name, STATUS_LABELS[t.status]])] },
        { name: 'Não contemplados', rows: [['Código', 'Tema'], ...(r.uncoveredTopics ?? []).map((t) => [t.code, t.name])] },
        { name: 'Evidências', rows: [['Data', 'Método', 'Registro', 'Público', 'Anexos'], ...r.consultations.map((c) => [dayBr(c.date), r.methods[c.method] ?? c.method, c.title, c.groupName ?? '', c.attachmentUrls.length])] },
        { name: 'Planos de ação', rows: [['Tema', 'Ação', 'Situação que motivou', 'Prioridade', 'Responsável', 'Prazo', 'Status', 'Evidência'], ...r.actions.map((a) => [a.topic?.code ?? '', a.description, a.opportunity ?? '', PRIORITIES[a.priority]?.label ?? a.priority, a.owner ?? '', dayBr(a.dueDate), a.statusLabel, a.evidence ?? ''])] },
      ]);
    } catch {
      notify('Não foi possível gerar a planilha Excel.');
    } finally {
      setXlsBusy(false);
    }
  }

  function spreadsheet() {
    if (!report) return;
    const dim = (d: EsgReport['topics'][number]['impact']) => [d.average == null ? '' : score(d.average), String(d.valid), String(d.na), d.insufficient ? 'Dados insuficientes' : d.band ?? ''];
    void downloadSheet('Materialidade ESG', `materialidade-esg-${year}.xlsx`, [
      ['Código', 'Tema', 'Pilar', 'Impacto (média)', 'Impacto (válidas)', 'Impacto (NA)', 'Impacto (faixa)', 'Financeira (média)', 'Financeira (válidas)', 'Financeira (NA)', 'Financeira (faixa)', 'Situação'],
      ...report.topics.map((t) => [t.code, t.name, PILLARS[t.pillar], ...dim(t.impact), ...dim(t.financial), STATUS_LABELS[t.status]].map(csvSafe)),
      [],
      ['Critério de auditoria', 'Resposta', 'Evidência'],
      ...report.criteria.map((c) => [c.question, c.answer, c.evidence].map(csvSafe)),
    ]);
  }

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!report) return <p className="text-sm text-slate-500">Carregando…</p>;
  const material = new Set(report.priorities.map((t) => t.id));
  const metCount = report.criteria.filter((c) => c.answer === 'Sim').length;
  const order: Record<string, number> = { Não: 0, Parcial: 1, Sim: 2 };
  const criteria = [...report.criteria].sort((a, b) => (order[a.answer] ?? 1) - (order[b.answer] ?? 1));
  const topicName = new Map(report.topics.map((t) => [t.id, `${t.code} — ${t.name}`]));
  const last = report.validations[0];
  const tq = topicQuery.trim().toLowerCase();
  const topicsShown = report.topics.filter((t) => !tq || `${t.code} ${t.name}`.toLowerCase().includes(tq));
  const noAttachment = report.consultations.filter((c) => !c.attachmentUrls.length).length;
  const entities = [...new Set(history.map((h) => h.entity))].sort();
  const historyShown = history.filter((h) => !historyEntity || h.entity === historyEntity);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Relatório de materialidade — {year}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <ReportBar sentAt={sentAt} onSentAt={setSentAt} busy={pdfBusy ? 'pdf' : xlsBusy ? 'xlsx' : ''} actions={[
            { key: 'pdf', label: 'Relatório em PDF', icon: 'pdf', primary: true, run: () => void pdf() },
            { key: 'xlsx', label: 'Excel (.xlsx)', icon: 'xlsx', run: () => void excel() },
            { key: 'csv', label: 'CSV', icon: 'csv', run: spreadsheet },
          ]} />
          <div>
            <div className="flex items-center gap-3">
              <p className="text-sm font-medium text-slate-800">Critérios de auditoria: {metCount} de {report.criteria.length} atendidos</p>
              {report.criteria.length > 0 && <span className="h-2 w-32 overflow-hidden rounded bg-slate-100" aria-hidden><span className="block h-full bg-emerald-500" style={{ width: `${(metCount / report.criteria.length) * 100}%` }} /></span>}
            </div>
            <p className="mb-1 text-xs text-slate-500">Respostas calculadas só com o que está registrado no sistema (temas, respostas, consultas e validação). Nada é marcado como concluído sem registro. Os que faltam aparecem primeiro.</p>
          </div>
          <ul className="divide-y text-sm">
            {criteria.map((c) => (
              <li key={c.question} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-3">
                <span className={`w-fit shrink-0 rounded border px-2 py-0.5 text-xs font-semibold ${ANSWER_BADGE[c.answer] ?? ''}`}>{c.answer}</span>
                <div><p className="font-medium text-slate-900">{c.question}</p><p className="text-xs text-slate-600">{c.evidence}</p></div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Validação da gestão</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {last
            ? <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Última validação: <strong>{last.responsibleName}</strong>{last.responsibleRole ? ` (${last.responsibleRole})` : ''} em {dayBr(last.validatedAt)} · {nOf(last.approvedTopics.length, 'tema aprovado', 'temas aprovados')}. Uma nova validação passa a valer no relatório.</p>
            : <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Nenhuma validação em {year}: o relatório sai como leitura preliminar até a gestão confirmar os temas materiais.</p>}
          <p className="text-xs text-slate-500">A consulta subsidia a decisão; a gestão confirma quais temas são materiais. Cada registro fica no histórico com data e responsável.</p>
          {last && !form.responsibleName && !form.approved.length && <button type="button" className="text-xs text-sky-700 underline" onClick={() => setForm({ ...form, responsibleName: last.responsibleName, responsibleRole: last.responsibleRole ?? '', approved: last.approvedTopics.filter((id) => topicName.has(id)) })}>Começar a partir da última validação (mesmo responsável e temas)</button>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="v-name">Responsável</Label><Input id="v-name" value={form.responsibleName} maxLength={150} onChange={(e) => setForm({ ...form, responsibleName: e.target.value })} /></div>
            <div><Label htmlFor="v-role">Cargo (opcional)</Label><Input id="v-role" value={form.responsibleRole} maxLength={150} onChange={(e) => setForm({ ...form, responsibleRole: e.target.value })} /></div>
          </div>
          <div>
            <Label htmlFor="v-decision">Decisão / ata da validação</Label>
            <textarea id="v-decision" className="min-h-20 w-full rounded-md border border-slate-300 p-2 text-sm" maxLength={5000} value={form.decision} onChange={(e) => setForm({ ...form, decision: e.target.value })} />
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Temas aprovados como materiais ({nOf(form.approved.length, 'selecionado', 'selecionados')})</legend>
            {report.topics.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {material.size > 0 && <button type="button" className="text-sky-700 underline" onClick={() => setForm({ ...form, approved: [...material] })}>Marcar os {material.size} acima do limite</button>}
                {form.approved.length > 0 && <button type="button" className="text-slate-600 underline" onClick={() => setForm({ ...form, approved: [] })}>Limpar seleção</button>}
              </div>
            )}
            {report.topics.length > 12 && <Input className="mt-2 h-8 max-w-xs" placeholder="Buscar tema" value={topicQuery} onChange={(e) => setTopicQuery(e.target.value)} aria-label="Buscar tema para aprovar" />}
            {!report.topics.length && <p className="text-xs text-slate-500">Nenhum tema cadastrado em {year}.</p>}
            <div className="mt-1 grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
              {topicsShown.map((t) => (
                <label key={t.id} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={form.approved.includes(t.id)} onChange={(e) => setForm({ ...form, approved: e.target.checked ? [...form.approved, t.id] : form.approved.filter((x) => x !== t.id) })} />
                  <span>{t.code} — {t.name}{material.has(t.id) && <span className="ml-1 text-xs text-rose-700">(acima do limite)</span>}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={saving || form.responsibleName.trim().length < 3 || form.decision.trim().length < 10} onClick={() => void validate()}>{saving ? 'Salvando…' : 'Registrar validação'}</Button>
            {(form.responsibleName.trim().length < 3 || form.decision.trim().length < 10) && <span className="text-xs text-slate-500">Falta: {[form.responsibleName.trim().length < 3 ? 'nome do responsável' : null, form.decision.trim().length < 10 ? `decisão (mínimo 10 letras${form.decision.trim().length ? `, ${form.decision.trim().length} até agora` : ''})` : null].filter(Boolean).join(' e ')}.</span>}
          </div>
          <ul className="divide-y border-t text-sm">
            {!report.validations.length && <li className="py-3 text-slate-500">Nenhuma validação registrada em {year}.</li>}
            {report.validations.map((v) => (
              <li key={v.id} className="py-3">
                <p className="font-medium">{v.responsibleName}{v.responsibleRole ? ` (${v.responsibleRole})` : ''} · {dayBr(v.validatedAt)}</p>
                <p className="text-xs text-slate-600">{v.decision}</p>
                <p className="text-xs text-slate-500">
                  {v.approvedTopics.length ? <button type="button" className="underline" onClick={() => setOpenValidation(openValidation === v.id ? null : v.id)}>{nOf(v.approvedTopics.length, 'tema aprovado', 'temas aprovados')}</button> : 'Nenhum tema aprovado'}
                  {v.validatedByName ? ` · registrado por ${v.validatedByName}` : ''}
                </p>
                {openValidation === v.id && <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">{v.approvedTopics.map((id) => <li key={id}>{topicName.get(id) ?? 'Tema excluído'}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Evidências documentais</CardTitle>
          {report.consultations.length > 0 && <p className="text-xs text-slate-500">{nOf(report.consultations.length, 'registro', 'registros')}{noAttachment ? <span className="text-amber-700"> · {noAttachment} sem anexo comprobatório (anexe em <a className="underline" href={`?ano=${year}&aba=partes`}>Partes interessadas</a>)</span> : ' · todos com anexo'}</p>}
        </CardHeader>
        <CardContent className="text-sm">
          {!report.consultations.length && <p className="text-slate-500">Nenhuma consulta registrada em {year}. Registre atas, auditorias, entrevistas e documentos em <a className="underline" href={`?ano=${year}&aba=partes`}>Partes interessadas</a>.</p>}
          <ul className="divide-y">
            {report.consultations.map((c) => (
              <li key={c.id} className="py-2">
                <p className="font-medium">{c.title}</p>
                <p className="text-xs text-slate-600">{report.methods[c.method] ?? c.method} · <InlineDate value={c.date} label={c.title} onSave={(d) => changeDate('consultations', c.id, d)} />{c.groupName ? ` · ${c.groupName}` : ''} · {c.attachmentUrls.length ? c.attachmentUrls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="mr-2 text-sky-700 underline">Anexo {i + 1}</a>) : <span className="text-amber-700">sem anexo</span>}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Histórico de alterações</CardTitle>
          {entities.length > 1 && (
            <select className="h-8 rounded-md border border-slate-300 bg-white px-2 text-sm" value={historyEntity} onChange={(e) => { setHistoryEntity(e.target.value); setHistoryLimit(30); }} aria-label="Filtrar histórico">
              <option value="">Tudo ({history.length})</option>
              {entities.map((en) => <option key={en} value={en}>{en} ({history.filter((h) => h.entity === en).length})</option>)}
            </select>
          )}
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {!history.length && <li className="py-2 text-slate-500">Sem registros.</li>}
            {historyShown.slice(0, historyLimit).map((h) => (
              <li key={h.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-3">
                <span className="shrink-0 text-xs text-slate-500 sm:w-44">{new Date(h.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {h.actorName ?? '—'}</span>
                <span><span className="mr-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-700">{h.entity}</span><span className="font-medium">{h.action.toLowerCase()}</span>{h.detail ? <span className="text-slate-600"> — {h.detail}</span> : ''}</span>
              </li>
            ))}
          </ul>
          {historyShown.length > historyLimit && <Button variant="outline" size="sm" className="mt-2" onClick={() => setHistoryLimit(historyLimit + 30)}>Mostrar mais ({historyShown.length - historyLimit})</Button>}
        </CardContent>
      </Card>
    </div>
  );
}
