'use client';

import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Download, FileUp, ListChecks, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { csvSafe } from '@/lib/csv';
import { downloadSheet } from '@/lib/excel-kit';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { QuestionImportDialog, downloadQuestionTemplate } from './question-import';
import { QuestionsDialog } from './questions';
import { RELATION_HELP, endDay, isStaffGroup, todayLocal, PILLARS, STATUS_LABELS, SURVEY_STATUS, dayBr, score, surveyUrl, whatsappShare, type EsgGroup, type EsgResults, type EsgSurvey, type EsgTopic } from '@/lib/esg';
import { nOf } from '@/lib/utils';

type Form = {
  title: string; description: string; unitName: string; anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean;
  startsAt: string; endsAt: string; groups: Record<string, string[]>;
};

const emptyForm = (): Form => ({ title: '', description: '', unitName: '', anonymous: true, requireJustification: false, requireAllTopics: true, startsAt: '', endsAt: '', groups: {} });

/** Exporta os resultados consolidados de um questionário (planilha Excel). */
async function exportSurvey(s: EsgSurvey) {
  try {
    const { data } = await api.get<EsgResults>('/esg/results', { params: { year: s.referenceYear, surveyId: s.id } });
    void downloadSheet('Resultado do questionário', `materialidade-${s.referenceYear}-${s.title.replace(/[^\w-]+/g, '-').slice(0, 40)}.xlsx`, [
      ['codigo', 'tema', 'pilar', 'media_impacto', 'validas_impacto', 'na_impacto', 'faixa_impacto', 'media_financeira', 'validas_financeira', 'na_financeira', 'faixa_financeira', 'situacao'],
      ...data.topics.map((t) => [t.code, t.name, PILLARS[t.pillar], score(t.impact.average), String(t.impact.valid), String(t.impact.na), t.impact.insufficient ? 'Dados insuficientes' : t.impact.band ?? '', score(t.financial.average), String(t.financial.valid), String(t.financial.na), t.financial.insufficient ? 'Dados insuficientes' : t.financial.band ?? '', STATUS_LABELS[t.status]].map(csvSafe)),
    ]);
  } catch (e) {
    notify(apiErrorMessage(e, 'Não foi possível exportar os resultados.'));
  }
}

/** Imprime só o QR Code com o título e o link (não a tela do painel). */
function printQr(title: string, url: string) {
  const svg = document.querySelector('[data-share-qr] svg')?.outerHTML;
  const w = window.open('', '_blank', 'width=600,height=750');
  if (!w || !svg) { notify('Não foi possível abrir a impressão. Libere pop-ups para este site.'); return; }
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:32px;color:#0f172a}svg{width:320px;height:320px}p{word-break:break-all}</style></head><body><h1>${esc(title)}</h1><p>Responda pelo celular, sem criar conta (leva poucos minutos):</p>${svg}<p>${esc(url)}</p></body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

export function ShareDialog({ survey, onClose }: { survey: EsgSurvey; onClose: () => void }) {
  const url = surveyUrl(survey.publicToken);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Compartilhar questionário</DialogTitle>
          <DialogDescription>Quem recebe responde pelo celular, sem criar conta. {survey.kind === 'PERGUNTAS' && 'Links por público ficam em Perguntas. '}{survey.status !== 'PUBLISHED' && <strong className="text-amber-700">Publique o questionário para receber respostas.</strong>}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-lg border bg-white p-3" data-share-qr><QRCodeSVG value={url} size={200} level="M" includeMargin /></div>
          <div className="flex w-full gap-2">
            <Input readOnly value={url} className="text-xs" onFocus={(e) => e.target.select()} />
            <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(url); notify('Link copiado.', 'success'); }} aria-label="Copiar link"><Copy className="h-4 w-4" /></Button>
          </div>
          <a className="w-full rounded-md bg-emerald-600 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-emerald-700" href={whatsappShare(survey.title, survey.publicToken)} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
          <Button variant="outline" className="w-full" onClick={() => printQr(survey.title, url)}>Imprimir QR Code</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Questionários do ano: criar, editar (nova versão se já respondido), duplicar, publicar, encerrar, reabrir, compartilhar, exportar e excluir. */
/** O que falta para o questionário andar (aparece em destaque no cartão). */
function nextStep(s: EsgSurvey): string {
  if (s.status === 'DRAFT') return s.kind === 'PERGUNTAS' ? 'conferir as perguntas e os vínculos com a matriz (Perguntas e links) e publicar.' : 'conferir os públicos e temas (Editar) e publicar.';
  if (s.status === 'PUBLISHED') return s.responses ? 'acompanhar as respostas e encerrar no prazo para gerar as sugestões de plano.' : 'enviar os links ou o QR Code aos públicos (Compartilhar).';
  return s.responses ? 'ver os resultados na Matriz e em Indicadores, e registrar a validação da gestão em Relatórios.' : 'encerrado sem respostas: reabra e divulgue, ou duplique para uma nova consulta.';
}

export function EsgSurveys({ year }: { year: number }) {
  const [surveys, setSurveys] = useState<EsgSurvey[]>([]);
  const [groups, setGroups] = useState<EsgGroup[]>([]);
  const [topics, setTopics] = useState<EsgTopic[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<EsgSurvey | 'new' | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState<EsgSurvey | null>(null);
  const [importing, setImporting] = useState(false);
  const [questionsOf, setQuestionsOf] = useState<string | null>(null);

  const load = useCallback(() => Promise.all([
    api.get<EsgSurvey[]>('/esg/surveys', { params: { year } }),
    api.get<EsgGroup[]>('/esg/groups'),
    api.get<EsgTopic[]>('/esg/topics', { params: { year } }),
  ]).then(([s, g, t]) => { setSurveys(s.data); setGroups(g.data); setTopics(t.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os questionários.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  const open = (s: EsgSurvey | 'new') => {
    setEditing(s);
    setForm(s === 'new' ? emptyForm() : {
      title: s.title, description: s.description ?? '', unitName: s.unitName ?? '', anonymous: s.anonymous, requireJustification: s.requireJustification, requireAllTopics: s.requireAllTopics,
      startsAt: s.startsAt?.slice(0, 10) ?? '', endsAt: endDay(s.endsAt), groups: Object.fromEntries(s.config.filter((c) => c.include !== false).map((c) => [c.groupId, c.topicIds])),
    });
  };

  async function suggest(groupId: string) {
    try {
      const { data } = await api.get<{ topicIds: string[] }>('/esg/suggest', { params: { groupId, year } });
      setForm((f) => ({ ...f, groups: { ...f.groups, [groupId]: [...new Set([...(f.groups[groupId] ?? []), ...data.topicIds])] } }));
      notify(data.topicIds.length ? `${nOf(data.topicIds.length, 'tema sugerido', 'temas sugeridos')}. Confira e ajuste.` : 'Nenhum tema combina com as palavras deste público. Marque os temas manualmente.', data.topicIds.length ? 'success' : 'info');
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível sugerir temas.'));
    }
  }

  const importedEdit = editing !== 'new' && editing?.kind === 'PERGUNTAS';

  async function save() {
    if (form.title.trim().length < 3) { notify('Informe o título.'); return; }
    if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) { notify('O encerramento não pode ser antes do início.'); return; }
    if (editing !== 'new' && editing && editing.responses > 0 && !(await confirmAction({ title: 'Questionário já respondido', message: `Ao salvar, o questionário passa para a versão ${editing.version + 1}. As ${editing.responses} respostas recebidas continuam ligadas à versão ${editing.version}.`, confirmLabel: 'Salvar nova versão' }))) return;
    setSaving(true);
    try {
      const body = {
        title: form.title.trim(), description: form.description.trim() || null, referenceYear: editing !== 'new' && editing ? editing.referenceYear : year, unitName: form.unitName.trim() || null,
        anonymous: form.anonymous, requireJustification: form.requireJustification, requireAllTopics: form.requireAllTopics,
        startsAt: form.startsAt || null, endsAt: form.endsAt || null,
        // Importado: só a escolha dos públicos que participam (as perguntas vêm do arquivo).
        groups: Object.entries(form.groups).filter(([, ids]) => importedEdit || ids.length).map(([groupId, topicIds]) => ({ groupId, topicIds })),
      };
      if (editing === 'new') await api.post('/esg/surveys', body);
      else if (editing) await api.put(`/esg/surveys/${editing.id}`, body);
      notify('Questionário salvo.', 'success');
      setEditing(null);
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar o questionário.'));
    } finally {
      setSaving(false);
    }
  }

  async function act(s: EsgSurvey, action: 'publish' | 'close' | 'reopen' | 'duplicate') {
    const labels = { publish: 'publicado', close: 'encerrado', reopen: 'reaberto', duplicate: 'duplicado' };
    const confirms: Partial<Record<typeof action, { title: string; message: string; label: string }>> = {
      publish: { title: `Publicar "${s.title}"?`, message: 'Os links passam a receber respostas. Depois de publicado, mudanças nas perguntas geram uma nova versão (as respostas recebidas ficam ligadas à versão em que foram dadas).', label: 'Publicar' },
      close: { title: `Encerrar "${s.title}"?`, message: `Os links deixam de receber respostas (${nOf(s.responses, 'recebida', 'recebidas')}). O sistema gera as sugestões de plano de ação a partir dos resultados. Dá para reabrir depois.`, label: 'Encerrar' },
    };
    const conf = confirms[action];
    if (conf && !(await confirmAction({ title: conf.title, message: conf.message, confirmLabel: conf.label }))) return;
    try {
      const { data } = await api.post<{ suggestionsCreated?: number }>(`/esg/surveys/${s.id}/${action}`);
      notify(`Questionário ${labels[action]}.${data?.suggestionsCreated ? ` ${nOf(data.suggestionsCreated, 'sugestão de plano de ação gerada', 'sugestões de plano de ação geradas')}: aprove em Planos de ação.` : ''}`, 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível concluir.'));
    }
  }

  async function remove(s: EsgSurvey) {
    if (!(await confirmAction({ title: `Excluir "${s.title}"?`, message: s.responses ? `As ${s.responses} respostas recebidas também serão excluídas e deixam de servir como evidência. Não tem como desfazer.` : 'Não tem como desfazer.', confirmLabel: 'Excluir', danger: true }))) return;
    try {
      await api.delete(`/esg/surveys/${s.id}`);
      notify('Questionário excluído.', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível excluir.'));
    }
  }

  const VISTEC_TITLE = 'Questionário de Materialidade VISTEC – 7 Públicos';
  async function createVistec() {
    if (!(await confirmAction({ title: `Cadastrar "${VISTEC_TITLE}" em ${year}?`, message: 'Cria um rascunho com as 50 perguntas do arquivo da VISTEC, separadas pelos 7 públicos (textos, focos, temas e alternativas do arquivo). Depois é só conferir, publicar e enviar os links.', confirmLabel: 'Cadastrar rascunho' }))) return;
    try {
      const { data } = await api.post<{ survey: { id: string }; questions: number; createdGroups: string[]; pendingLinks: number }>('/esg/surveys/template/vistec', null, { params: { year } });
      notify(`Rascunho criado com ${data.questions} perguntas${data.createdGroups.length ? `; públicos cadastrados: ${data.createdGroups.join(', ')}` : ''}${data.pendingLinks ? `; ${data.pendingLinks === 1 ? '1 vínculo com a matriz aguarda' : `${data.pendingLinks} vínculos com a matriz aguardam`} validação` : ''}.`, 'success');
      void load();
      setQuestionsOf(data.survey.id);
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível cadastrar o questionário.'));
    }
  }

  const activeGroups = groups.filter((g) => g.active);
  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">Crie por temas da matriz ou importe as perguntas de um CSV. Nenhum público é obrigatório. O respondente não vê as notas da gestão.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => open('new')} disabled={!topics.length}><Plus className="mr-1.5 h-4 w-4" />Criar questionário</Button>
          <Button variant="outline" onClick={() => setImporting(true)}><FileUp className="mr-1.5 h-4 w-4" />Importar CSV</Button>
          <Button variant="outline" onClick={downloadQuestionTemplate}><Download className="mr-1.5 h-4 w-4" />Baixar modelo CSV</Button>
        </div>
      </div>
      {!surveys.some((s) => s.title === VISTEC_TITLE) && (
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <p>Questionário da VISTEC disponível: <strong>{VISTEC_TITLE}</strong> (50 perguntas, 7 públicos).{!topics.length ? ' Importe os temas do ano antes para as perguntas já se ligarem à matriz.' : ''}</p>
          <Button size="sm" onClick={() => void createVistec()}>Cadastrar questionário VISTEC</Button>
        </div>
      )}
      {!topics.length && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Para criar por temas, cadastre ou importe os temas de {year} em Matriz de materialidade. A importação de perguntas por CSV funciona sem eles (o vínculo com a matriz pode ser feito depois).</p>}
      {!surveys.length ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-slate-500">Nenhum questionário em {year}. Cadastre o questionário VISTEC acima, importe as perguntas de um CSV ou crie por temas da matriz.</p> : surveys.map((s) => (
        <Card key={s.id} className="shadow-sm">
          <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900">{s.title}</p>
                <span className={`rounded-md border px-2 py-0.5 text-xs ${SURVEY_STATUS[s.status]?.badge}`}>{SURVEY_STATUS[s.status]?.label ?? s.status}</span>
                <span className="text-xs text-slate-500">versão {s.version} · {s.anonymous ? 'anônimo' : 'identificado'}{s.kind === 'PERGUNTAS' ? ' · importado (CSV)' : ''}</span>
              </div>
              <p className="text-xs text-slate-600">
                {s.kind === 'PERGUNTAS'
                  ? `${nOf(s.config.filter((c) => c.include !== false).length, 'público', 'públicos')} · ${nOf(s.questions, 'pergunta', 'perguntas')}`
                  : `${nOf(s.config.length, 'público', 'públicos')} · ${nOf(new Set(s.config.flatMap((c) => c.topicIds)).size, 'tema', 'temas')}`} · {nOf(s.responses, 'resposta', 'respostas')}
                {s.unitName ? ` · ${s.unitName}` : ''} · {s.startsAt ? `de ${dayBr(s.startsAt)} ` : ''}{s.endsAt ? `até ${dayBr(endDay(s.endsAt))}` : 'sem prazo'}
              </p>
              <p className="text-xs text-slate-500">{s.config.filter((c) => c.include !== false).map((c) => c.label || groups.find((g) => g.id === c.groupId)?.name).filter(Boolean).join(' · ')}</p>
              {s.status === 'PUBLISHED' && s.endsAt && endDay(s.endsAt) < todayLocal() && <p className="text-xs font-medium text-rose-700">Prazo vencido em {dayBr(endDay(s.endsAt))}: os links já não aceitam respostas. Encerre para gerar as sugestões ou prorrogue em Editar.</p>}
              <p className="text-xs font-medium text-sky-800">Próximo passo: {nextStep(s)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:max-w-md lg:justify-end">
              {s.status === 'DRAFT' && <Button size="sm" onClick={() => void act(s, 'publish')}>Publicar</Button>}
              {s.status === 'PUBLISHED' && <Button size="sm" onClick={() => setSharing(s)}><Share2 className="mr-1.5 h-4 w-4" />Compartilhar</Button>}
              {s.status === 'PUBLISHED' && <Button size="sm" variant="outline" onClick={() => void act(s, 'close')}>Encerrar</Button>}
              {s.status === 'CLOSED' && <Button size="sm" variant="outline" onClick={() => void act(s, 'reopen')}>Reabrir</Button>}
              {s.kind === 'PERGUNTAS' && <Button size="sm" variant="outline" onClick={() => setQuestionsOf(s.id)}><ListChecks className="mr-1.5 h-4 w-4" />Perguntas e links</Button>}
              {s.status !== 'PUBLISHED' && <Button size="sm" variant="outline" onClick={() => setSharing(s)}><Share2 className="mr-1.5 h-4 w-4" />Compartilhar</Button>}
              <Button size="sm" variant="outline" onClick={() => open(s)}><Pencil className="mr-1.5 h-4 w-4" />Editar</Button>
              <a className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium hover:bg-slate-50" href={`/dashboard/esg?aba=respostas&ano=${s.referenceYear}&questionario=${s.id}`}>Respostas ({s.responses})</a>
              <Button size="sm" variant="ghost" title={s.responses ? 'Exportar respostas (planilha)' : 'Sem respostas para exportar'} aria-label={`Exportar respostas de ${s.title}`} onClick={() => void exportSurvey(s)} disabled={!s.responses}><Download className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" title="Duplicar (novo rascunho)" aria-label={`Duplicar ${s.title}`} onClick={() => void act(s, 'duplicate')}><Copy className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" className="text-rose-700" title="Excluir" aria-label={`Excluir ${s.title}`} onClick={() => void remove(s)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o) setEditing(null); }}>
          <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{editing === 'new' ? `Novo questionário (${year})` : `Editar — ${editing.title}`}</DialogTitle>
              <DialogDescription>{importedEdit ? 'Questionário importado: dados gerais, período e públicos participantes.' : 'As perguntas mudam conforme o público escolhido pelo respondente. Cada tema tem duas notas: impacto e financeira (1 a 5 ou NA).'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div><Label htmlFor="s-title">Título *</Label><Input id="s-title" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
              <div><Label htmlFor="s-desc">Descrição (aparece para quem responde)</Label><textarea id="s-desc" rows={3} maxLength={3000} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div><Label htmlFor="s-unit">Unidade operacional</Label><Input id="s-unit" maxLength={150} value={form.unitName} onChange={(e) => setForm({ ...form, unitName: e.target.value })} /></div>
                <div><Label htmlFor="s-start">Início</Label><Input id="s-start" type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></div>
                <div><Label htmlFor="s-end">Encerramento</Label><Input id="s-end" type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={form.anonymous} onChange={(e) => setForm({ ...form, anonymous: e.target.checked })} />Resposta anônima</label>
                {!importedEdit && <label className="flex items-center gap-2"><input type="checkbox" checked={form.requireAllTopics} onChange={(e) => setForm({ ...form, requireAllTopics: e.target.checked })} />Todos os temas obrigatórios (NA permitido)</label>}
                {!importedEdit && <label className="flex items-center gap-2"><input type="checkbox" checked={form.requireJustification} onChange={(e) => setForm({ ...form, requireJustification: e.target.checked })} />Justificativa obrigatória</label>}
              </div>
              {importedEdit && (
                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-medium text-slate-800">Públicos que participam desta aplicação</p>
                  <p className="text-xs text-slate-500">Desmarcar tira o público do formulário; o cadastro dele e as perguntas continuam. Para mudar perguntas, reimporte o CSV. {RELATION_HELP}</p>
                  {([['Funcionários da empresa', true], ['Públicos externos', false]] as const).map(([title, staff]) => {
                    const list = editing.config.map((c) => ({ c, name: c.label || groups.find((g) => g.id === c.groupId)?.name || '—' })).filter((x) => isStaffGroup(x.name) === staff);
                    if (!list.length) return null;
                    return (
                      <div key={title} className="space-y-1">
                        <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
                        {list.map(({ c, name }) => (
                          <label key={c.groupId} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={c.groupId in form.groups} onChange={(e) => setForm((f) => { const next = { ...f.groups }; if (e.target.checked) next[c.groupId] = []; else delete next[c.groupId]; return { ...f, groups: next }; })} />
                            {name}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
              {!importedEdit && <div className="space-y-3">
                <p className="text-sm font-medium text-slate-800">Públicos participantes e temas de cada um</p>
                <p className="text-xs text-slate-500">{RELATION_HELP}</p>
                {[...activeGroups].sort((a, b) => Number(isStaffGroup(b.name)) - Number(isStaffGroup(a.name))).map((g, i, arr) => {
                  const chosen = form.groups[g.id] ?? [];
                  const on = g.id in form.groups;
                  const heading = i === 0 || isStaffGroup(arr[i - 1].name) !== isStaffGroup(g.name) ? (isStaffGroup(g.name) ? 'Funcionários da empresa' : 'Públicos externos') : null;
                  return (
                    <div key={g.id} className="space-y-1">
                    {heading && <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{heading}</p>}
                    <div className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                          <input type="checkbox" checked={on} onChange={(e) => setForm((f) => { const next = { ...f.groups }; if (e.target.checked) next[g.id] = next[g.id] ?? []; else delete next[g.id]; return { ...f, groups: next }; })} />
                          {g.name}
                        </label>
                        {on && (
                          <div className="flex gap-2 text-xs">
                            <button type="button" className="text-emerald-700 underline" onClick={() => void suggest(g.id)}>Sugerir temas</button>
                            <button type="button" className="text-slate-700 underline" onClick={() => setForm((f) => ({ ...f, groups: { ...f.groups, [g.id]: topics.map((t) => t.id) } }))}>Todos</button>
                            <button type="button" className="text-slate-700 underline" onClick={() => setForm((f) => ({ ...f, groups: { ...f.groups, [g.id]: [] } }))}>Nenhum</button>
                          </div>
                        )}
                      </div>
                      {on && (
                        <div className="mt-2 grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2">
                          {topics.map((t) => (
                            <label key={t.id} className="flex items-start gap-2 text-xs">
                              <input type="checkbox" className="mt-0.5" checked={chosen.includes(t.id)} onChange={(e) => setForm((f) => ({ ...f, groups: { ...f.groups, [g.id]: e.target.checked ? [...(f.groups[g.id] ?? []), t.id] : (f.groups[g.id] ?? []).filter((x) => x !== t.id) } }))} />
                              <span><span className="font-mono text-slate-500">{t.code}</span> {t.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      {on && <p className="mt-1 text-xs text-slate-500">{nOf(chosen.length, 'tema', 'temas')} para este público.</p>}
                    </div>
                    </div>
                  );
                })}
                {!activeGroups.length && <p className="text-sm text-slate-500">Nenhum público ativo. Ative em Partes interessadas.</p>}
              </div>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
              <Button disabled={saving} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {sharing && <ShareDialog survey={sharing} onClose={() => setSharing(null)} />}
      {importing && <QuestionImportDialog year={year} groups={groups} topics={topics} surveys={surveys} onClose={() => setImporting(false)} onImported={() => { setImporting(false); void load(); }} />}
      {questionsOf && <QuestionsDialog surveyId={questionsOf} onClose={() => { setQuestionsOf(null); void load(); }} />}
    </div>
  );
}
