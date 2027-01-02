'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, FileUp, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { layoutMatrix } from '@/lib/matrix-layout';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogSection, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { ErrorBanner } from '@/components/page-states';
import { SheetImportDialog, type SheetImportConfig } from '@/components/sheet-import';
import { CRITICALITY, criticalityOf, PILLARS, PILLAR_COLORS, STATUS_BADGES, STATUS_LABELS, dimensionText, score, type EsgGroup, type EsgResults, type EsgTopic, type MaterialityStatus, type Pillar, type TopicResult } from '@/lib/esg';
import { nOf } from '@/lib/utils';

/**
 * Matriz de dupla materialidade: X = financeira, Y = impacto; cada ponto é um tema (cor do pilar).
 * Só entram os temas com dados suficientes nas duas dimensões; as linhas tracejadas são o limite.
 */
export function MatrixChart({ topics, limit, onSelect, selectedId, alert }: { topics: TopicResult[]; limit: number; onSelect?: (t: TopicResult) => void; selectedId?: string | null; alert?: Set<string> }) {
  const W = 520, H = 420, P = 44;
  const [zoom, setZoom] = useState(true);
  const [stack, setStack] = useState<TopicResult[] | null>(null);
  const plotted = topics.filter((t) => !t.impact.insufficient && !t.financial.insufficient && t.impact.average != null && t.financial.average != null);
  // Ampliar: a escala começa logo abaixo do menor valor (ou do limite), para separar pontos próximos.
  const values = plotted.flatMap((t) => [t.impact.average!, t.financial.average!]);
  const auto = values.length ? Math.max(1, Math.floor(Math.min(...values, limit) * 2) / 2 - 0.5) : 1;
  const lo = zoom ? auto : 1;
  const span = 5 - lo;
  const x = (v: number) => P + ((v - lo) / span) * (W - P - 16);
  const y = (v: number) => H - P - ((v - lo) / span) * (H - P - 16);
  const step = span <= 3 ? 0.5 : 1;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= 5.001; v += step) ticks.push(Math.round(v * 2) / 2);
  const groups = layoutMatrix(plotted.map((t) => ({ item: t, cx: x(t.financial.average!), cy: y(t.impact.average!), code: t.code })), { r: 7, charW: 6.2, lineH: 12, bounds: { x: P, y: 16, w: W - P - 16, h: H - P - 34 } });
  return (
    <div>
      {auto > 1 && (
        <div className="mb-1 flex items-center gap-2 text-xs text-slate-600">
          <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={zoom} onChange={(e) => setZoom(e.target.checked)} />Ampliar a região dos pontos (escala de {score(auto)} a 5)</label>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-[640px] text-slate-700" role="img" aria-label="Matriz de dupla materialidade">
        <rect x={x(limit)} y={16} width={W - 16 - x(limit)} height={y(limit) - 16} className="fill-rose-50" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={16} y2={H - P} className="stroke-slate-200" />
            <line x1={P} x2={W - 16} y1={y(v)} y2={y(v)} className="stroke-slate-200" />
            <text x={x(v)} y={H - P + 16} textAnchor="middle" fontSize="11" fill="currentColor" opacity={0.75}>{score(v)}</text>
            <text x={P - 10} y={y(v) + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity={0.75}>{score(v)}</text>
          </g>
        ))}
        <line x1={x(limit)} x2={x(limit)} y1={16} y2={H - P} stroke="#e11d48" strokeDasharray="5 4" />
        <line x1={P} x2={W - 16} y1={y(limit)} y2={y(limit)} stroke="#e11d48" strokeDasharray="5 4" />
        {/* Nome de cada quadrante: o que fazer com os temas que caem ali. */}
        <g fontSize="9.5" fill="currentColor" opacity={0.55} pointerEvents="none">
          <text x={W - 16} y={11} textAnchor="end" fontWeight="700" fill="#be123c" opacity={1}>PRIORIDADE: material nas duas ↘</text>
          <text x={P} y={11}>↙ Material por impacto</text>
          <text x={W - 20} y={H - P - 6} textAnchor="end">Material financeiramente</text>
          <text x={P + 6} y={H - P - 6}>Abaixo dos limites: monitorar</text>
        </g>
        <text x={(W + P) / 2} y={H - 6} textAnchor="middle" fontSize="12" fill="currentColor" fontWeight="600">Materialidade financeira</text>
        <text x={12} y={(H - P) / 2} textAnchor="middle" fontSize="12" fill="currentColor" fontWeight="600" transform={`rotate(-90 12 ${(H - P) / 2})`}>Materialidade de impacto</text>
        {groups.filter((g) => g.leader).map((g) => (
          <line key={`l${g.label}`} x1={g.cx} y1={g.cy} x2={g.anchor === 'end' ? g.lx + 2 : g.lx - 2} y2={g.ly - 4} stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.8} />
        ))}
        {groups.map((g) => {
          const sel = g.items.findIndex((t) => t.id === selectedId);
          // Vários temas no mesmo ponto: abre a lista para escolher qual ver.
          const pick = () => { if (g.items.length > 1) setStack(g.items); else { setStack(null); onSelect?.(g.items[0]); } };
          const first = g.items[0];
          return (
            <g key={g.items.map((t) => t.id).join('|')} onClick={pick} className={onSelect ? 'cursor-pointer' : undefined}>
              {/* Tema crítico ou alto sem plano de ação: anel vermelho em volta do ponto. */}
              {alert && g.items.some((t) => alert.has(t.id)) && <circle cx={g.cx} cy={g.cy} r={12} fill="none" stroke="#e11d48" strokeWidth={2} strokeDasharray="3 2" pointerEvents="none" />}
              <circle cx={g.cx} cy={g.cy} r={sel >= 0 ? 9 : 7} fill={PILLAR_COLORS[(g.items[Math.max(sel, 0)] ?? first).pillar].dot} fillOpacity={0.85} stroke={sel >= 0 ? '#0f172a' : '#fff'} strokeWidth={2}>
                <title>{g.items.map((t) => `${t.code} — ${t.name}`).join('\n')}{`\nImpacto ${score(first.impact.average)} · Financeira ${score(first.financial.average)}`}{g.items.length > 1 ? `\n${g.items.length} temas com a mesma nota${onSelect ? ' (clique para escolher)' : ''}` : ''}</title>
              </circle>
              {g.items.length > 1 && <text x={g.cx} y={g.cy + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff" pointerEvents="none">{g.items.length}</text>}
              <text x={g.lx} y={g.ly} textAnchor={g.anchor} fontSize="10" fill="currentColor" pointerEvents="none" paintOrder="stroke" stroke="hsl(var(--card))" strokeWidth={3} strokeLinejoin="round">{g.label}</text>
            </g>
          );
        })}
      </svg>
      {stack && onSelect && (
        <div className="mt-2 max-w-[640px] rounded-md border bg-white p-2 text-sm" role="group" aria-label="Temas no mesmo ponto">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-600">
            <span>{stack.length} temas com a mesma nota (impacto {score(stack[0].impact.average)} · financeira {score(stack[0].financial.average)}):</span>
            <button type="button" className="underline" onClick={() => setStack(null)}>fechar</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {stack.map((t) => (
              <button key={t.id} type="button" className="rounded border px-2 py-1 text-left text-xs hover:bg-slate-50" onClick={() => onSelect(t)}>
                <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: PILLAR_COLORS[t.pillar].dot }} /><span className="font-mono">{t.code}</span> {t.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-700">
        {(Object.keys(PILLARS) as Pillar[]).map((p) => (
          <span key={p} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PILLAR_COLORS[p].dot }} />{PILLARS[p]}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="inline-block h-0 w-4 border-t-2 border-dashed border-rose-600" />Limite de materialidade ({score(limit)})</span>
        {alert && alert.size > 0 && <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-dashed border-rose-600" />Precisa de plano de ação ({alert.size})</span>}
        <span className="w-full text-slate-500">Quanto mais para cima e para a direita, mais prioritário. Clique num ponto para ver as notas de cada público.</span>
      </div>
      {topics.length > plotted.length && (
        <p className="mt-1 text-xs text-slate-500">{nOf(topics.length - plotted.length, 'tema', 'temas')} fora da matriz por dados insuficientes ou sem avaliação.</p>
      )}
    </div>
  );
}

/** Respostas de um tema (clique no ponto da matriz). Sem identificação de quem respondeu. */
export function TopicDetail({ topicId, year, onClose }: { topicId: string; year: number; onClose: () => void }) {
  const [data, setData] = useState<{ topic: EsgTopic; answers: { impact: number | null; financial: number | null; justification: string | null; group: string; survey: string; submittedAt: string }[] } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.get(`/esg/topics/${topicId}/detail`, { params: { year } }).then((r) => { if (alive) setData(r.data); }).catch((e) => { if (alive) setError(apiErrorMessage(e, 'Não foi possível carregar o tema.')); });
    return () => { alive = false; };
  }, [topicId, year, attempt]);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{data ? `${data.topic.code} — ${data.topic.name}` : 'Tema'}</DialogTitle>
          <DialogDescription>{data?.topic.description ?? 'Avaliações recebidas neste ano (sem identificar quem respondeu).'}</DialogDescription>
        </DialogHeader>
        {error && <ErrorBanner message={error} onRetry={() => { setError(''); setAttempt((n) => n + 1); }} />}
        {data && (data.answers.length ? (
          <ul className="divide-y text-sm">
            {data.answers.map((a, i) => (
              <li key={i} className="py-2">
                <p className="font-medium text-slate-900">{a.group} <span className="font-normal text-slate-500">· {a.survey} · {new Date(a.submittedAt).toLocaleDateString('pt-BR')}</span></p>
                <p className="text-slate-700">Impacto: {a.impact ?? 'NA'} · Financeira: {a.financial ?? 'NA'}</p>
                {a.justification && <p className="text-slate-600">“{a.justification}”</p>}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">Nenhuma avaliação deste tema no ano.</p>)}
      </DialogContent>
    </Dialog>
  );
}

const EMPTY = { code: '', name: '', description: '', pillar: 'AMBIENTAL' as Pillar, groupIds: [] as string[], impactScore: '', financialScore: '', classification: '' };

function topicImport(year: number, groups: EsgGroup[]): SheetImportConfig {
  return {
    endpoint: `/esg/topics/import?year=${year}`,
    title: `Importar temas materiais (${year})`,
    description: 'Uma linha por tema, com código, nome e pilar (Ambiental, Social ou Governança). Tema com o mesmo código no ano é atualizado. Públicos separados por "|", com o nome igual ao cadastrado. Salve a planilha do Excel como CSV.',
    columns: {
      codigo: 'code', 'código': 'code', code: 'code',
      tema: 'name', nome: 'name', 'nome do tema': 'name',
      descricao: 'description', 'descrição': 'description',
      pilar: 'pillar', dimensao: 'pillar', esg: 'pillar',
      publicos: 'groups', 'públicos': 'groups', 'publicos relacionados': 'groups', stakeholders: 'groups',
      impacto: 'impact', 'avaliacao de impacto': 'impact',
      financeira: 'financial', 'avaliacao financeira': 'financial',
      classificacao: 'classification', 'classificação': 'classification', 'classificacao de materialidade': 'classification',
    },
    required: [{ field: 'code', header: 'codigo' }, { field: 'name', header: 'tema' }, { field: 'pillar', header: 'pilar' }],
    template: {
      fileName: `modelo-temas-materiais-${year}.csv`,
      rows: [
        ['codigo', 'tema', 'descricao', 'pilar', 'publicos', 'impacto', 'financeira', 'classificacao'],
        ['(código da sua matriz)', '(nome do tema)', '(descrição)', 'Social', groups[0]?.name ?? '', '', '', ''],
      ],
    },
    noun: ['tema', 'temas'],
    resultKey: { field: 'code', header: 'Código', mono: true },
    previewNote: (r) => (Number(r.updated) ? (Number(r.updated) === 1 ? '1 tema com o mesmo código será atualizado.' : `${r.updated} temas com o mesmo código serão atualizados.`) : null),
    doneMessage: (r) => `${nOf(Number(r.created ?? 0), 'tema novo', 'temas novos')} e ${nOf(Number(r.updated ?? 0), 'atualizado', 'atualizados')}.`,
  };
}

/** Matriz de materialidade: o gráfico e o cadastro dos temas do ano (criar, editar, excluir e importar). */
export function EsgMatrix({ year }: { year: number }) {
  const [topics, setTopics] = useState<EsgTopic[]>([]);
  const [results, setResults] = useState<EsgResults | null>(null);
  const [groups, setGroups] = useState<EsgGroup[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<EsgTopic | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [plans, setPlans] = useState<{ id: string; topicId: string | null; status: string; description: string; priority: string }[]>([]);
  const [showCovered, setShowCovered] = useState(false);
  const [statusFilter, setStatusFilter] = useState<MaterialityStatus | ''>('');
  const [pillarFilter, setPillarFilter] = useState<Pillar | ''>('');
  const [search, setSearch] = useState('');

  const load = useCallback(() => Promise.all([
    api.get<EsgTopic[]>('/esg/topics', { params: { year } }),
    api.get<EsgResults>('/esg/results', { params: { year } }),
    api.get<EsgGroup[]>('/esg/groups'),
    api.get<{ id: string; topicId: string | null; status: string; description: string; priority: string }[]>('/esg/actions', { params: { year } }).catch(() => ({ data: [] })),
  ]).then(([t, r, g, a]) => { setTopics(t.data); setResults(r.data); setGroups(g.data); setPlans(a.data); setError(''); })
    .catch((e) => setError(apiErrorMessage(e, 'Não foi possível carregar os temas.'))), [year]);
  useEffect(() => { void load(); }, [load]);

  /** Os 36 temas citados no questionário VISTEC; códigos já cadastrados no ano não mudam. */
  async function createVistecTopics() {
    if (!(await confirmAction({ title: `Cadastrar temas em ${year}?`, message: 'Cadastra os 36 temas citados no questionário de materialidade da VISTEC (códigos E, S e G), com nomes sugeridos a partir das perguntas. Códigos que já existem no ano não são alterados. Depois, confira e edite os nomes conforme a matriz oficial.', confirmLabel: 'Cadastrar temas' }))) return;
    try {
      const { data } = await api.post<{ created: number; skipped: number; linked: number; pendingLinks: number }>('/esg/topics/template/vistec', null, { params: { year } });
      notify(`${nOf(data.created, 'tema cadastrado', 'temas cadastrados')}${data.skipped ? `, ${data.skipped} já existiam` : ''}.${data.linked ? ` ${nOf(data.linked, 'pergunta do questionário ligada', 'perguntas do questionário ligadas')} aos temas${data.pendingLinks ? ` (${data.pendingLinks} aguardam validação em Perguntas e links)` : ''}.` : ''}`, 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível cadastrar os temas.'));
    }
  }

  const open = (t: EsgTopic | 'new') => {
    setEditing(t);
    setForm(t === 'new' ? EMPTY : { code: t.code, name: t.name, description: t.description ?? '', pillar: t.pillar, groupIds: t.groupIds, impactScore: t.impactScore?.toString() ?? '', financialScore: t.financialScore?.toString() ?? '', classification: t.classification ?? '' });
  };

  async function save() {
    const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
    const impact = num(form.impactScore);
    const financial = num(form.financialScore);
    if ([impact, financial].some((v) => v != null && (!Number.isFinite(v) || v < 1 || v > 5))) { notify('As avaliações da gestão vão de 1 a 5 (ou vazio).'); return; }
    setSaving(true);
    try {
      const body = { code: form.code.trim(), name: form.name.trim(), description: form.description.trim() || null, pillar: form.pillar, groupIds: form.groupIds, impactScore: impact, financialScore: financial, classification: form.classification.trim() || null, referenceYear: year };
      if (editing === 'new') await api.post('/esg/topics', body);
      else if (editing) await api.put(`/esg/topics/${editing.id}`, body);
      notify('Tema salvo.', 'success');
      setEditing(null);
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível salvar o tema.'));
    } finally {
      setSaving(false);
    }
  }

  async function remove(t: EsgTopic) {
    if (!(await confirmAction({ title: `Excluir ${t.code}?`, message: `O tema "${t.name}" sai da matriz de ${year}. Tema já avaliado em questionário não pode ser excluído.`, confirmLabel: 'Excluir', danger: true }))) return;
    try {
      await api.delete(`/esg/topics/${t.id}`);
      notify('Tema excluído.', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível excluir o tema.'));
    }
  }

  const resultOf = new Map(results?.topics.map((t) => [t.id, t]) ?? []);
  // Planos por tema: aprovados (em execução ou concluídos) e sugestões aguardando aprovação.
  const planCount = new Map<string, { active: number; suggested: number }>();
  for (const a of plans) {
    if (!a.topicId || a.status === 'DESCARTADO') continue;
    const c = planCount.get(a.topicId) ?? { active: 0, suggested: 0 };
    if (a.status === 'SUGERIDO') c.suggested++; else c.active++;
    planCount.set(a.topicId, c);
  }
  const ORDER: MaterialityStatus[] = ['AMBAS', 'IMPACTO', 'FINANCEIRA', 'ABAIXO', 'PENDENTE'];
  const statusOf = (t: EsgTopic): MaterialityStatus => resultOf.get(t.id)?.status ?? 'PENDENTE';
  const counts = Object.fromEntries(ORDER.map((k) => [k, topics.filter((t) => statusOf(t) === k).length])) as Record<MaterialityStatus, number>;
  const isMaterial = (st: MaterialityStatus) => st === 'AMBAS' || st === 'IMPACTO' || st === 'FINANCEIRA';
  const q = search.trim().toLowerCase();
  const strength = (t: EsgTopic) => { const r = resultOf.get(t.id); return (r?.impact.average ?? 0) + (r?.financial.average ?? 0); };
  const shown = topics
    .filter((t) => (!statusFilter || statusOf(t) === statusFilter) && (!pillarFilter || t.pillar === pillarFilter) && (!q || `${t.code} ${t.name} ${t.description ?? ''}`.toLowerCase().includes(q)))
    .sort((a, b) => ORDER.indexOf(statusOf(a)) - ORDER.indexOf(statusOf(b)) || strength(b) - strength(a) || a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  const pending = counts.PENDENTE;
  // Criticidade: temas críticos ou altos; "precisa de plano" = sem plano aprovado (planejado, em andamento ou concluído).
  const bands = results?.settings.bands ?? [];
  const criticalFrom = bands.length ? Math.max(...bands.map((b) => b.from)) : 4.5;
  const critical = (results?.topics ?? [])
    .map((t) => ({ t, c: criticalityOf(t, criticalFrom) }))
    .filter((x): x is { t: TopicResult; c: NonNullable<ReturnType<typeof criticalityOf>> } => !!x.c)
    .sort((a, b) => b.c.score - a.c.score);
  const needPlan = critical.filter((x) => !planCount.get(x.t.id)?.active);
  const covered = critical.filter((x) => planCount.get(x.t.id)?.active);
  const alertIds = new Set(needPlan.map((x) => x.t.id));
  const suggestionOf = (topicId: string) => plans.filter((a) => a.topicId === topicId && a.status === 'SUGERIDO').sort((a, b) => ({ ALTA: 0, MEDIA: 1, BAIXA: 2 }[a.priority] ?? 1) - ({ ALTA: 0, MEDIA: 1, BAIXA: 2 }[b.priority] ?? 1))[0];

  async function approve(id: string) {
    try {
      await api.patch(`/esg/actions/${id}`, { status: 'PLANEJADO' });
      notify('Sugestão aprovada: o tema agora tem plano de ação. Defina responsável e prazo em Planos de ação.', 'success');
      void load();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível aprovar a sugestão.'));
    }
  }
  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <Card className="shadow-sm">
        <CardHeader className="border-b"><CardTitle className="text-base">Matriz de dupla materialidade — {year}</CardTitle></CardHeader>
        <CardContent className="pt-4">
          {results && results.topics.some((t) => !t.impact.insufficient && !t.financial.insufficient)
            ? <MatrixChart topics={results.topics} limit={results.settings.materialityLimit} onSelect={(t) => setSelected(t.id)} selectedId={selected} alert={alertIds} />
            : <p className="text-sm text-slate-500">{!topics.length ? 'Cadastre os temas do ano (abaixo) e publique um questionário em Questionários.' : `Nenhum tema com avaliações suficientes ainda: ${pending} de ${topics.length} estão pendentes. Cada tema precisa de pelo menos ${results?.settings.minValidAnswers ?? 3} avaliações válidas em cada dimensão (ajuste em Indicadores e resultados).`}</p>}
        </CardContent>
      </Card>

      {critical.length > 0 && (
        <Card className={`shadow-sm ${needPlan.length ? 'border-rose-200' : 'border-emerald-200'}`}>
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className={`h-4 w-4 ${needPlan.length ? 'text-rose-600' : 'text-emerald-600'}`} />
              {needPlan.length ? `Pontos que precisam de plano de ação (${needPlan.length})` : 'Todos os temas críticos têm plano de ação'}
            </CardTitle>
            <p className="text-xs text-slate-500">Crítico: material nas duas dimensões ou nota na faixa mais alta (a partir de {score(criticalFrom)}). Alto: material em uma dimensão. Coberto = tem plano aprovado (planejado, em andamento ou concluído).</p>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y text-sm">
              {needPlan.map(({ t, c }) => {
                const sug = suggestionOf(t.id);
                return (
                  <li key={t.id} className="flex flex-col gap-2 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${CRITICALITY[c.level].badge}`}>{CRITICALITY[c.level].label}</span>
                        <button type="button" className="text-left font-medium text-slate-900 hover:underline" onClick={() => setSelected(t.id)}><span className="font-mono text-xs text-slate-500">{t.code}</span> {t.name}</button>
                      </div>
                      <p className="text-xs text-slate-600">{c.reason}</p>
                      {sug && <p className="text-xs text-violet-800">Sugestão pronta: {sug.description}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {sug && <Button size="sm" onClick={() => void approve(sug.id)}>Aprovar sugestão</Button>}
                      <a href={`?ano=${year}&aba=planos`} className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-xs font-medium hover:bg-slate-50">{sug ? 'Ver em Planos de ação' : 'Criar plano'}</a>
                    </div>
                  </li>
                );
              })}
            </ul>
            {covered.length > 0 && (
              <div className="border-t px-4 py-2 text-xs text-slate-600">
                <button type="button" className="underline" onClick={() => setShowCovered(!showCovered)}>{showCovered ? 'Ocultar' : 'Ver'} {nOf(covered.length, 'tema crítico ou alto', 'temas críticos ou altos')} já com plano</button>
                {showCovered && <ul className="mt-1 space-y-0.5">{covered.map(({ t, c }) => <li key={t.id}><span className={`mr-1 rounded border px-1 ${CRITICALITY[c.level].badge}`}>{CRITICALITY[c.level].label}</span>{t.code} {t.name} · {nOf(planCount.get(t.id)?.active ?? 0, 'plano', 'planos')}</li>)}</ul>}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader className="flex flex-col gap-2 border-b sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Temas materiais de {year} ({topics.length})</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void createVistecTopics()}><ListPlus className="mr-1.5 h-4 w-4" />Cadastrar temas</Button>
            <Button size="sm" variant="outline" onClick={() => setImporting(true)}><FileUp className="mr-1.5 h-4 w-4" />Importar planilha</Button>
            <Button size="sm" onClick={() => open('new')}><Plus className="mr-1.5 h-4 w-4" />Novo tema</Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {topics.length > 0 && (
            <div className="space-y-2 border-b px-4 py-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por situação">
                <button type="button" onClick={() => setStatusFilter('')} className={`rounded-md border px-2 py-1 text-xs ${!statusFilter ? 'border-slate-900 font-semibold' : 'border-slate-200'}`}>Todos ({topics.length})</button>
                {ORDER.map((k) => (
                  <button key={k} type="button" onClick={() => setStatusFilter(statusFilter === k ? '' : k)} aria-pressed={statusFilter === k}
                    className={`rounded-md border px-2 py-1 text-xs ${STATUS_BADGES[k]} ${statusFilter === k ? 'ring-2 ring-slate-900/30 font-semibold' : ''}`}>{STATUS_LABELS[k]} ({counts[k]})</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Input className="h-8 w-56" placeholder="Buscar tema ou código…" aria-label="Buscar tema" value={search} onChange={(e) => setSearch(e.target.value)} />
                <select aria-label="Pilar" className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs" value={pillarFilter} onChange={(e) => setPillarFilter(e.target.value as Pillar | '')}>
                  <option value="">Todos os pilares</option>
                  {(Object.keys(PILLARS) as Pillar[]).map((p) => <option key={p} value={p}>{PILLARS[p]}</option>)}
                </select>
                <span className="self-center text-xs text-slate-500">Ordem: prioridade (situação e notas).</span>
              </div>
            </div>
          )}
          {!topics.length ? (
            <p className="px-6 py-8 text-sm text-slate-600">Nenhum tema para {year}. Importe a matriz de materialidade da empresa (planilha com código, tema, descrição e pilar) ou cadastre os temas um a um. Os dados originais da matriz não são alterados automaticamente.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-600">
                  <tr><th className="px-4 py-2">Código</th><th className="px-4 py-2">Tema</th><th className="px-4 py-2">Pilar</th><th className="px-4 py-2">Consulta: impacto</th><th className="px-4 py-2">Consulta: financeira</th><th className="px-4 py-2">Situação</th><th className="px-4 py-2">Plano de ação</th><th className="px-4 py-2 text-right">Ações</th></tr>
                </thead>
                <tbody className="divide-y">
                  {!shown.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-500">Nenhum tema com esse filtro.</td></tr>}
                  {shown.map((t) => {
                    const r = resultOf.get(t.id);
                    const st = statusOf(t);
                    const pc = planCount.get(t.id);
                    return (
                      <tr key={t.id} className="align-top hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-xs">{t.code}</td>
                        <td className="px-4 py-2"><button type="button" className="text-left font-medium text-slate-900 hover:underline" onClick={() => setSelected(t.id)} title="Ver as avaliações de cada público">{t.name}</button>{t.description && <p className="text-xs text-slate-500 line-clamp-2">{t.description}</p>}</td>
                        <td className="px-4 py-2"><span className={`rounded-md border px-2 py-0.5 text-xs ${PILLAR_COLORS[t.pillar].badge}`}>{PILLARS[t.pillar]}</span></td>
                        <td className="px-4 py-2 text-xs">{r ? dimensionText(r.impact) : '—'}</td>
                        <td className="px-4 py-2 text-xs">{r ? dimensionText(r.financial) : '—'}</td>
                        <td className="px-4 py-2"><span className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-xs ${STATUS_BADGES[st]}`}>{STATUS_LABELS[st]}</span></td>
                        <td className="px-4 py-2 text-xs">
                          {pc?.active ? <span className="text-emerald-800">{nOf(pc.active, 'plano', 'planos')}</span> : isMaterial(st) ? <span className="font-medium text-amber-800">Sem plano</span> : <span className="text-slate-400">—</span>}
                          {!!pc?.suggested && <span className="block whitespace-nowrap text-violet-800">+{pc.suggested} sugerido{pc.suggested > 1 ? 's' : ''}</span>}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => open(t)} aria-label={`Editar ${t.code}`}><Pencil className="h-4 w-4" /></Button>
                          <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => void remove(t)} aria-label={`Excluir ${t.code}`}><Trash2 className="h-4 w-4" /></Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o) setEditing(null); }}>
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>{editing === 'new' ? 'Novo tema material' : `Editar ${editing.code}`}</DialogTitle>
              <DialogDescription>Quem responde vê só o nome e a descrição. A avaliação da gestão é opcional.</DialogDescription>
            </DialogHeader>
            <DialogSection title="Tema">
              <div className="grid grid-cols-[7rem_1fr] gap-3">
                <div><Label htmlFor="t-code">Código *</Label><Input id="t-code" maxLength={30} placeholder="Ex.: G03" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></div>
                <div><Label htmlFor="t-pillar">Pilar *</Label>
                  <select id="t-pillar" className="h-8 w-full border border-input bg-white px-2 text-sm" value={form.pillar} onChange={(e) => setForm({ ...form, pillar: e.target.value as Pillar })}>
                    {(Object.keys(PILLARS) as Pillar[]).map((p) => <option key={p} value={p}>{PILLARS[p]}</option>)}
                  </select>
                </div>
              </div>
              <div><Label htmlFor="t-name">Nome do tema *</Label><Input id="t-name" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><Label htmlFor="t-desc">Descrição <span className="font-normal text-slate-400">(opcional)</span></Label><textarea id="t-desc" rows={2} maxLength={2000} placeholder="O que este tema cobre, em uma ou duas frases" className="w-full border border-input px-3 py-2 text-sm" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            </DialogSection>
            <DialogSection title="Públicos relacionados" hint={form.groupIds.length ? nOf(form.groupIds.length, 'selecionado', 'selecionados') : 'Marque quem é afetado por este tema.'} className="border-t border-slate-100 pt-4">
              <div className="flex flex-wrap gap-2">
                {groups.map((g) => {
                  const on = form.groupIds.includes(g.id);
                  return (
                    <button key={g.id} type="button" aria-pressed={on} onClick={() => setForm({ ...form, groupIds: on ? form.groupIds.filter((x) => x !== g.id) : [...form.groupIds, g.id] })}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'}`}>
                      {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}{g.name}
                    </button>
                  );
                })}
              </div>
            </DialogSection>
            <DialogSection title="Avaliação da gestão" hint="Opcional. Notas de 1 a 5; não aparecem para quem responde." className="border-t border-slate-100 pt-4">
              <div className="grid grid-cols-3 gap-3">
                <div><Label htmlFor="t-imp">Impacto</Label><Input id="t-imp" inputMode="decimal" placeholder="1 a 5" value={form.impactScore} onChange={(e) => setForm({ ...form, impactScore: e.target.value })} /></div>
                <div><Label htmlFor="t-fin">Financeira</Label><Input id="t-fin" inputMode="decimal" placeholder="1 a 5" value={form.financialScore} onChange={(e) => setForm({ ...form, financialScore: e.target.value })} /></div>
                <div><Label htmlFor="t-cls">Classificação</Label><Input id="t-cls" maxLength={60} placeholder="Ex.: Alta" value={form.classification} onChange={(e) => setForm({ ...form, classification: e.target.value })} /></div>
              </div>
            </DialogSection>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
              <Button disabled={saving || !form.code.trim() || form.name.trim().length < 2} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <SheetImportDialog config={topicImport(year, groups)} open={importing} onClose={() => setImporting(false)} onImported={() => { setImporting(false); void load(); }} />
      {selected && <TopicDetail topicId={selected} year={year} onClose={() => setSelected(null)} />}
    </div>
  );
}
