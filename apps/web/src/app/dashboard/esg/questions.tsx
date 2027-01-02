'use client';

import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Copy, Download, FileSpreadsheet, Link2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { downloadXlsx } from '@/lib/esg-excel';
import { ErrorBanner } from '@/components/page-states';
import { isStaffGroup, score, surveyUrl, whatsappShare, type DimensionStats, type Pillar } from '@/lib/esg';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { nOf } from '@/lib/utils';

type Question = {
  id: string; externalId: string; groupId: string; groupName: string; order: number; text: string; topicCodes: string[]; topicIds: string[];
  linkValidated: boolean; linkValidatedByName: string | null; dimensions: string[]; required: boolean; active: boolean;
  answers: number; impact: DimensionStats | null; financial: DimensionStats | null;
};
type Section = { groupId: string; name: string; registryName: string | null; groupActive: boolean; focus: string | null; include: boolean; respondents: number; questions: number };
export type SurveyQuestions = {
  survey: { id: string; title: string; status: string; publicToken: string; referenceYear: number; version: number; responses: number };
  sections: Section[]; questions: Question[]; topics: { id: string; code: string; name: string; pillar: Pillar }[];
};

const naPct = (d: DimensionStats | null) => (d && d.valid + d.na ? `${Math.round((d.na / (d.valid + d.na)) * 100)}%` : '—');
const avg = (d: DimensionStats | null) => (d ? (d.valid ? score(d.average) : '—') : 'não se aplica');

/** Links do questionário: geral (o participante escolhe o público) e um por público (já entra no grupo dele). */
function PublicLinks({ data }: { data: SurveyQuestions }) {
  const [qr, setQr] = useState<string | null>(null);
  const token = data.survey.publicToken;
  const inc = data.sections.filter((s) => s.include);
  const staff = inc.filter((s) => isStaffGroup(s.name));
  const rows = [
    { id: '', name: 'Link geral (a pessoa diz a relação com a empresa e, se for funcionária, o grupo)', head: null as string | null },
    ...staff.map((s, i) => ({ id: s.groupId, name: s.name, head: i === 0 ? 'Funcionários da empresa' : null })),
    ...inc.filter((s) => !isStaffGroup(s.name)).map((s, i) => ({ id: s.groupId, name: s.name, head: i === 0 ? 'Públicos externos' : null })),
  ];
  return (
    <div className="space-y-2">
      {data.survey.status !== 'PUBLISHED' && <p className="text-xs text-amber-700">Publique o questionário para os links receberem respostas.</p>}
      <ul className="divide-y rounded-md border text-sm">
        {rows.map((r) => {
          const url = surveyUrl(token, r.id || undefined);
          return (
            <li key={r.id || 'geral'} className="flex flex-col gap-2 p-2 sm:flex-row sm:items-center">
              <span className="min-w-0 flex-1 font-medium">{r.head && <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">{r.head}</span>}{r.name}</span>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(url); notify('Link copiado.', 'success'); }}><Copy className="mr-1 h-3.5 w-3.5" />Copiar</Button>
                <a className="inline-flex h-8 items-center rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700" href={whatsappShare(`${data.survey.title}${r.id ? ` — ${r.name}` : ''}`, token, r.id || undefined)} target="_blank" rel="noreferrer">WhatsApp</a>
                <Button size="sm" variant="outline" onClick={() => setQr(qr === url ? null : url)}>QR Code</Button>
              </div>
              {qr === url && <div className="rounded-lg border bg-white p-2 sm:order-last"><QRCodeSVG value={url} size={160} level="M" includeMargin /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Vínculo de uma pergunta com os temas da matriz: a gestão confere e valida (só então entra na média dos temas). */
function LinkEditor({ q, topics, onSaved }: { q: Question; topics: SurveyQuestions['topics']; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>(q.topicIds);
  const [busy, setBusy] = useState(false);
  const byId = new Map(topics.map((t) => [t.id, t]));
  async function save(validated: boolean) {
    setBusy(true);
    try {
      await api.patch(`/esg/questions/${q.id}/links`, { topicIds: chosen, validated });
      notify(validated ? 'Vínculo validado.' : 'Vínculo salvo como pendente.', 'success');
      setOpen(false);
      onSaved();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar o vínculo.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        {q.topicIds.map((id) => <span key={id} className="rounded border bg-slate-50 px-1.5 py-0.5"><span className="font-mono">{byId.get(id)?.code ?? '?'}</span> {byId.get(id)?.name ?? 'tema excluído'}</span>)}
        {!q.topicIds.length && <span className="text-amber-700">Sem tema vinculado{q.topicCodes.length ? ` (códigos do arquivo: ${q.topicCodes.join(', ')})` : ''}</span>}
        {q.linkValidated
          ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />validado{q.linkValidatedByName ? ` por ${q.linkValidatedByName}` : ''}</span>
          : <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800">aguarda validação</span>}
        <button type="button" className="text-sky-700 underline" onClick={() => { setChosen(q.topicIds); setOpen(!open); }}><Link2 className="mr-0.5 inline h-3.5 w-3.5" />{open ? 'fechar' : 'vincular / validar'}</button>
      </div>
      {open && (
        <div className="space-y-2 rounded-md border bg-slate-50 p-2">
          <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
            {topics.map((t) => (
              <label key={t.id} className="flex items-start gap-1.5">
                <input type="checkbox" className="mt-0.5" checked={chosen.includes(t.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, t.id] : chosen.filter((x) => x !== t.id))} />
                <span><span className="font-mono text-slate-500">{t.code}</span> {t.name}</span>
              </label>
            ))}
            {!topics.length && <p className="text-amber-700">Nenhum tema cadastrado neste ano. Importe os temas em Matriz de materialidade: as perguntas se ligam sozinhas pelos códigos do arquivo.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !chosen.length} onClick={() => void save(true)}>Salvar e validar</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(false)}>Salvar como pendente</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Perguntas do questionário importado: públicos, links, indicadores por pergunta e vínculos com a matriz. */
export function QuestionsDialog({ surveyId, onClose }: { surveyId: string; onClose: () => void }) {
  const [data, setData] = useState<SurveyQuestions | null>(null);
  const [error, setError] = useState('');
  const [group, setGroup] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);

  const load = useCallback(() => api.get<SurveyQuestions>(`/esg/surveys/${surveyId}/questions`)
    .then((r) => { setData(r.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar as perguntas.'))), [surveyId]);
  useEffect(() => { void load(); }, [load]);

  const active = data?.questions.filter((q) => q.active) ?? [];
  const pending = active.filter((q) => !q.linkValidated && q.topicIds.length);
  const shown = active.filter((q) => (!group || q.groupId === group) && (!pendingOnly || !q.linkValidated));

  const unlinked = active.filter((q) => !q.topicIds.length && q.topicCodes.length);
  async function relink() {
    try {
      const { data: r } = await api.post<{ linked: number; direct: number; pending: number; withoutTopic: number }>(`/esg/surveys/${surveyId}/questions/relink`);
      notify(r.linked ? `${nOf(r.linked, 'pergunta ligada', 'perguntas ligadas')}: ${r.direct} direto e ${r.pending} aguardando validação${r.withoutTopic ? `; ${r.withoutTopic} com códigos que não existem na matriz do ano` : ''}.` : 'Nenhum código do arquivo existe na matriz deste ano. Confira os códigos dos temas cadastrados.', r.linked ? 'success' : 'info');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível vincular.'));
    }
  }

  async function validateAll() {
    if (!data || !pending.length) return;
    if (!(await confirmAction({ title: `Validar ${nOf(pending.length, 'vínculo', 'vínculos')}?`, message: 'As notas dessas perguntas passam a entrar na média de cada tema vinculado. Confira antes: uma pergunta ligada a vários temas soma a mesma nota em todos eles.', confirmLabel: 'Validar vínculos' }))) return;
    try {
      const { data: r } = await api.post<{ validated: number }>(`/esg/surveys/${surveyId}/questions/validate-links`, { questionIds: pending.map((q) => q.id) });
      notify(`${nOf(r.validated, 'vínculo validado', 'vínculos validados')}.`, 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível validar.'));
    }
  }

  const tableRows = () => {
    const codes = new Map(data!.topics.map((t) => [t.id, t.code]));
    return [
      ['pergunta_id', 'publico', 'pergunta', 'temas_vinculados', 'vinculo_validado', 'respostas', 'media_impacto', 'validas_impacto', 'na_impacto', 'media_financeira', 'validas_financeira', 'na_financeira'],
      ...active.map((q) => [q.externalId, q.groupName, q.text, q.topicIds.map((id) => codes.get(id) ?? '').join('|'), q.linkValidated ? 'sim' : 'não', String(q.answers),
        q.impact?.average != null ? score(q.impact.average) : '', String(q.impact?.valid ?? ''), String(q.impact?.na ?? ''),
        q.financial?.average != null ? score(q.financial.average) : '', String(q.financial?.valid ?? ''), String(q.financial?.na ?? '')]),
    ];
  };
  const fileBase = data ? `perguntas-${data.survey.referenceYear}-${data.survey.title.replace(/[^\w-]+/g, '-').slice(0, 40)}` : 'perguntas';

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Perguntas — {data?.survey.title ?? '…'}</DialogTitle>
          <DialogDescription>Cada público vê só as perguntas dele. Médias sem NA; tema sem resposta fica sem nota (nunca zero).</DialogDescription>
        </DialogHeader>
        {error && <ErrorBanner message={error} onRetry={() => { setError(''); void load(); }} />}
        {!data ? <p className="text-sm text-slate-500">Carregando…</p> : (
          <div className="space-y-4">
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Links para responder</h3>
              <PublicLinks data={data} />
            </section>
            <section className="overflow-x-auto">
              <h3 className="mb-1 text-sm font-semibold">Públicos</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Público</th><th>Relação</th><th>Foco</th><th>Perguntas</th><th>Participantes</th><th>Situação</th></tr></thead>
                <tbody className="divide-y">
                  {data.sections.map((s) => (
                    <tr key={s.groupId}><td className="py-1 pr-2 font-medium">{s.name}{s.registryName && s.registryName !== s.name ? <span className="block text-xs font-normal text-slate-500">cadastro: {s.registryName}</span> : null}</td><td className="pr-2 text-xs">{isStaffGroup(s.name) ? 'Funcionário' : 'Externo'}</td><td className="pr-2 text-xs text-slate-600">{s.focus ?? '—'}</td><td>{s.questions}</td><td>{s.respondents}</td>
                      <td className="text-xs">{!s.include ? 'fora desta aplicação' : !s.groupActive ? <span className="text-amber-700">cadastro inativo</span> : 'participa'}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
            {!data.topics.length && unlinked.length > 0 && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Nenhum tema da matriz está cadastrado em {data.survey.referenceYear}, por isso as perguntas estão sem tema e não dá para validar. Importe os temas (códigos como S01, G03, E08) em <strong>Matriz de materialidade</strong>: as perguntas se ligam sozinhas pelos códigos do arquivo. O questionário já pode ser publicado e respondido; os vínculos podem ser feitos depois.
              </p>
            )}
            <section className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">Perguntas ({active.length})</h3>
                <select className="h-8 rounded-md border border-slate-300 bg-white px-2 text-sm" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Filtrar por público">
                  <option value="">Todos os públicos</option>
                  {data.sections.map((s) => <option key={s.groupId} value={s.groupId}>{s.name}</option>)}
                </select>
                <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} />Só vínculos pendentes</label>
                <div className="ml-auto flex flex-wrap gap-2">
                  {unlinked.length > 0 && data.topics.length > 0 && <Button size="sm" variant="outline" onClick={() => void relink()}>Vincular pelos códigos do arquivo ({unlinked.length})</Button>}
                  {pending.length > 0 && <Button size="sm" onClick={() => void validateAll()}>Validar vínculos pendentes ({pending.length})</Button>}
                  <Button size="sm" variant="outline" onClick={() => void downloadSheet('Perguntas da materialidade', `${fileBase}.xlsx`, tableRows().map((r) => r.map(csvSafe)))}><Download className="mr-1 h-4 w-4" />Excel</Button>
                  <Button size="sm" variant="outline" onClick={() => void downloadXlsx(fileBase, [{ name: 'Perguntas', rows: tableRows() }]).catch(() => notify('Não foi possível gerar a planilha.'))}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel</Button>
                </div>
              </div>
              <ul className="divide-y rounded-md border">
                {shown.map((q) => (
                  <li key={q.id} className="space-y-1 p-3 text-sm">
                    <p><span className="mr-2 font-mono text-xs text-slate-500">{q.externalId}</span>{q.text}{q.required && <span className="ml-1 text-xs text-rose-700">(obrigatória)</span>}</p>
                    <p className="text-xs text-slate-600">
                      {q.groupName} · {nOf(q.answers, 'resposta', 'respostas')} · Impacto: {avg(q.impact)}{q.impact ? ` (${nOf(q.impact.valid, 'válida', 'válidas')}, NA ${naPct(q.impact)})` : ''} · Financeira: {avg(q.financial)}{q.financial ? ` (${nOf(q.financial.valid, 'válida', 'válidas')}, NA ${naPct(q.financial)})` : ''}
                    </p>
                    <LinkEditor q={q} topics={data.topics} onSaved={() => void load()} />
                  </li>
                ))}
                {!shown.length && <li className="p-3 text-sm text-slate-500">Nenhuma pergunta neste filtro.</li>}
              </ul>
              {data.questions.some((q) => !q.active) && <p className="text-xs text-slate-500">{nOf(data.questions.filter((q) => !q.active).length, 'pergunta retirada', 'perguntas retiradas')} numa reimportação ficam guardadas com as respostas (fora do formulário).</p>}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
