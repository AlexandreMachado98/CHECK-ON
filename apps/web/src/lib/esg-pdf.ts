// ─── Relatório de evidências da Materialidade ESG (PDF) ─────────────────────
//
// Gerado no navegador a partir de GET /esg/report (dados reais do ano). Nada é inventado: seções sem
// registro aparecem como "sem registro". As bibliotecas só carregam quando a pessoa pede o PDF.

import { layoutMatrix } from './matrix-layout';
import { PILLARS, PILLAR_COLORS, STATUS_LABELS, dayBr, isoDayBr, score, type EsgSettings, type Pillar, type TopicResult } from './esg';

type QStats = { average: number | null; valid: number; na: number };
export const naPctOf = (d: QStats | null) => (d && d.valid + d.na ? Math.round((d.na / (d.valid + d.na)) * 1000) / 10 : null);

export interface EsgReport {
  organization: { name: string; cnpj: string | null } | null;
  year: number;
  generatedAt: string;
  period: { from: string | null; to: string | null };
  methodology: EsgSettings;
  weights: { groupId: string; name: string; weight: number }[];
  totals: { responses: number; groupsConsulted: number; surveys?: number; topics?: number; [k: string]: unknown };
  participation: { group: string; responses: number }[];
  surveys: { title: string; kind?: string; status: string; anonymous: boolean; unitName: string | null; publishedAt: string | null; closedAt: string | null; endsAt: string | null; version: number; responses: number; groups: number; questions?: number; groupNames?: string[] }[];
  questions?: { survey: string; externalId: string; group: string; text: string; topicCodes: string[]; linkValidated: boolean; answers: number; impact: QStats | null; financial: QStats | null }[];
  participationBySurvey?: { survey: string; sections: { name: string; respondents: number; questions: number }[] }[];
  groupComparison?: { group: string; respondents: number; impact: number | null; financial: number | null; valid: number; naPct: number | null }[];
  uncoveredTopics?: { id: string; code: string; name: string }[];
  topics: TopicResult[];
  priorities: TopicResult[];
  consultations: { id: string; groupName: string | null; method: string; title: string; description: string | null; date: string; attachmentUrls: string[] }[];
  validations: { id: string; responsibleName: string; responsibleRole: string | null; decision: string; approvedTopics: string[]; validatedAt: string; validatedByName: string | null }[];
  actions: { id: string; description: string; priority: string; opportunity: string | null; owner: string | null; dueDate: string | null; statusLabel: string; evidence: string | null; evidenceUrls: string[]; topic: { code: string; name: string } | null }[];
  criteria: { question: string; answer: string; evidence: string }[];
  methods: Record<string, string>;
}

const BRAND: [number, number, number] = [5, 150, 105];
const TEXT: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const PRIORITY_LABEL: Record<string, string> = { ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' };
const MARGIN = 14;
const SURVEY_LABEL: Record<string, string> = { DRAFT: 'Rascunho', PUBLISHED: 'Publicado', CLOSED: 'Encerrado' };

function hex(c: string): [number, number, number] {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

/** sentAt: data de envio informada na tela (AAAA-MM-DD); a hora real da geração também sai, para rastreabilidade. */
export async function downloadEsgReportPdf(r: EsgReport, sentAt: string): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? MARGIN;
  const table = { margin: { left: MARGIN, right: MARGIN }, styles: { fontSize: 8, cellPadding: 1.4, textColor: TEXT }, headStyles: { fillColor: BRAND, textColor: [255, 255, 255] as [number, number, number] } };
  let y = 0;
  const tbl = (opts: Parameters<typeof autoTable>[1]) => { autoTable(doc, opts); y = lastY(); };
  const ensure = (h: number) => { if (y + h > pageHeight - MARGIN) { doc.addPage(); y = MARGIN; } };
  const heading = (text: string) => {
    y += 7;
    ensure(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...BRAND);
    doc.text(text, MARGIN, y);
    y += 3;
  };
  const note = (text: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    const lines = doc.splitTextToSize(text, pageWidth - MARGIN * 2) as string[];
    ensure(lines.length * 4 + 2);
    doc.text(lines, MARGIN, y + 4);
    y += lines.length * 4 + 2;
  };

  // ── Cabeçalho ──
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(`Avaliação de Materialidade ESG — ${r.year}`, MARGIN, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${r.organization?.name ?? ''}${r.organization?.cnpj ? ` · CNPJ ${r.organization.cnpj}` : ''}`, MARGIN, 18);

  const v = r.validations[0];
  tbl({
    ...table,
    startY: 30,
    theme: 'plain',
    body: [
      ['Organização', r.organization?.name ?? '—'],
      ['Período da consulta', r.period.from ? `${dayBr(r.period.from)} a ${dayBr(r.period.to)}` : 'Sem questionário publicado'],
      ['Respostas recebidas', `${r.totals.responses} respostas de ${r.totals.groupsConsulted} públicos`],
      ['Questionários', String(r.surveys.length)],
      ['Responsável pela validação', v ? `${v.responsibleName}${v.responsibleRole ? ` (${v.responsibleRole})` : ''} em ${dayBr(v.validatedAt)}` : 'Validação ainda não registrada'],
      ['Data de envio', isoDayBr(sentAt)],
      ['Gerado pelo sistema em', new Date(r.generatedAt).toLocaleString('pt-BR')],
    ],
    columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold', textColor: MUTED } },
  });

  // ── Critérios de auditoria ──
  heading('Critérios de auditoria');
  tbl({ ...table, startY: y, head: [['Critério', 'Resposta', 'Evidência no sistema']], body: r.criteria.map((c) => [c.question, c.answer, c.evidence]), columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 18, fontStyle: 'bold' } } });

  // ── Metodologia ──
  heading('Metodologia');
  const m = r.methodology;
  note(`Escala de 1 a 5 para impacto (materialidade de impacto) e efeito financeiro (materialidade financeira); respostas "NA – Não sei avaliar" ficam fora das médias e tema sem resposta não recebe nota. Tema material a partir de ${score(m.materialityLimit)}; mínimo de ${m.minValidAnswers} avaliações válidas por dimensão (abaixo disso: dados insuficientes, sem classificação). Faixas: ${m.bands.map((b) => `${b.label} a partir de ${score(b.from)}`).join('; ')}. Pesos por público: ${r.weights.map((w) => `${w.name} ${score(w.weight)}`).join('; ') || '—'}.`);
  if (m.minValidAnswers < 3) note(`Atenção: mínimo de ${m.minValidAnswers} avaliação(ões) válida(s) por dimensão, abaixo do recomendado (3). Temas com menos de 3 avaliações têm base pequena: leitura preliminar, sujeita a mudar com novas respostas.`);
  if (m.methodology) note(m.methodology);
  if (r.questions?.length) note('Questionários importados: cada público responde só as perguntas dele. A nota de uma pergunta entra na média dos temas vinculados apenas depois que a gestão valida o vínculo (pergunta ligada a vários temas exige essa validação).');
  note('Consulta de percepção, sem respostas certas ou erradas. Os resultados consolidados subsidiam a validação da gestão e não a substituem; as avaliações originais da matriz não são alteradas.');

  // ── Públicos e questionários ──
  heading('Partes interessadas e participação');
  tbl({ ...table, startY: y, head: [['Público', 'Respostas']], body: r.participation.length ? r.participation.map((p) => [p.group, String(p.responses)]) : [['Sem respostas registradas', '']] });
  heading('Questionários aplicados');
  tbl({
    ...table, startY: y, head: [['Questionário', 'Situação', 'Publicado', 'Encerrado/prazo', 'Versão', 'Respostas']],
    body: r.surveys.length ? r.surveys.map((s) => [
      `${s.title}${s.unitName ? ` · ${s.unitName}` : ''}${s.anonymous ? ' (anônimo)' : ''}${s.kind === 'PERGUNTAS' ? ` · ${s.questions ?? 0} perguntas importadas` : ''}${s.groupNames?.length ? `\nPúblicos: ${s.groupNames.join(', ')}` : ''}`,
      SURVEY_LABEL[s.status] ?? s.status, dayBr(s.publishedAt), dayBr(s.closedAt ?? s.endsAt), String(s.version), String(s.responses),
    ]) : [['Nenhum questionário', '', '', '', '', '']],
  });
  for (const p of r.participationBySurvey ?? []) {
    heading(`Participação por público — ${p.survey}`);
    tbl({ ...table, startY: y, head: [['Público', 'Perguntas', 'Participantes']], body: p.sections.map((x) => [x.name, String(x.questions), String(x.respondents)]) });
  }
  if (r.groupComparison?.length) {
    heading('Comparativo entre públicos');
    tbl({ ...table, startY: y, head: [['Público', 'Participantes', 'Média impacto', 'Média financeira', 'NA']], body: r.groupComparison.map((g) => [g.group, String(g.respondents), score(g.impact), score(g.financial), g.naPct == null ? '—' : `${score(g.naPct)}%`]) });
  }

  // ── Matriz ──
  const size = 90;
  ensure(size + 30);
  heading('Matriz de dupla materialidade');
  const plotted = r.topics.filter((t) => t.impact.average != null && t.financial.average != null && !t.impact.insufficient && !t.financial.insufficient);
  const x0 = MARGIN + 12;
  const y0 = y + 4;
  // Mesma ampliação da tela: a escala começa logo abaixo do menor valor, para separar pontos próximos.
  const vals = plotted.flatMap((t) => [t.impact.average!, t.financial.average!]);
  const lo = vals.length ? Math.max(1, Math.floor(Math.min(...vals, m.materialityLimit) * 2) / 2 - 0.5) : 1;
  const span = 5 - lo;
  const step = span <= 3 ? 0.5 : 1;
  const px = (val: number) => x0 + ((val - lo) / span) * size;
  const py = (val: number) => y0 + size - ((val - lo) / span) * size;
  doc.setDrawColor(203, 213, 225);
  doc.rect(x0, y0, size, size);
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  for (let v = Math.ceil(lo / step) * step; v <= 5.001; v += step) { doc.text(score(v), px(v), y0 + size + 4, { align: 'center' }); doc.text(score(v), x0 - 2, py(v) + 1, { align: 'right' }); }
  doc.text('Materialidade financeira', x0 + size / 2 - 15, y0 + size + 9);
  doc.text('Impacto', x0 - 9, y0 - 2);
  doc.setDrawColor(239, 68, 68);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(px(m.materialityLimit), y0, px(m.materialityLimit), y0 + size);
  doc.line(x0, py(m.materialityLimit), x0 + size, py(m.materialityLimit));
  doc.setLineDashPattern([], 0);
  // Temas com a mesma nota viram um ponto só; rótulos vão para um lado livre.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  const charW = doc.getTextWidth('S00 · G00') / 9 * 1.08;
  const groups = layoutMatrix(plotted.map((t) => ({ item: t, cx: px(t.financial.average!), cy: py(t.impact.average!), code: t.code })), { r: 1.4, charW, lineH: 2.9, bounds: { x: x0, y: y0, w: size, h: size } });
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.15);
  for (const g of groups.filter((x) => x.leader)) doc.line(g.cx, g.cy, g.anchor === 'end' ? g.lx + 0.4 : g.lx - 0.4, g.ly - 0.9);
  for (const g of groups) {
    doc.setFillColor(...hex(PILLAR_COLORS[g.items[0].pillar].dot));
    doc.circle(g.cx, g.cy, g.items.length > 1 ? 1.7 : 1.3, 'F');
    doc.setTextColor(...TEXT);
    doc.text(g.label, g.lx, g.ly, { align: g.anchor === 'end' ? 'right' : 'left' });
  }
  doc.setFontSize(7);
  let ly = y0 + 4;
  for (const p of Object.keys(PILLARS) as Pillar[]) {
    doc.setFillColor(...hex(PILLAR_COLORS[p].dot));
    doc.circle(x0 + size + 8, ly - 1, 1.3, 'F');
    doc.setTextColor(...TEXT);
    doc.text(PILLARS[p], x0 + size + 11, ly);
    ly += 5;
  }
  doc.setTextColor(...MUTED);
  doc.text(doc.splitTextToSize(`${plotted.length} de ${r.topics.length} temas com dados suficientes nas duas dimensões. Linhas tracejadas: limite de materialidade (${score(m.materialityLimit)}).${lo > 1 ? ` Escala ampliada de ${score(lo)} a 5.` : ''} Temas com a mesma nota aparecem num só ponto, com os códigos juntos.`, pageWidth - (x0 + size + 8) - MARGIN) as string[], x0 + size + 8, ly + 4);
  y = y0 + size + 12;

  // ── Resultados ──
  heading('Resultados por tema');
  const dim = (d: TopicResult['impact']) => (d.insufficient ? `Insuficiente (${d.valid})` : `${score(d.average)} · ${d.band ?? ''} (${d.valid})`);
  tbl({
    ...table, startY: y, head: [['Código', 'Tema', 'Pilar', 'Impacto', 'Financeira', 'Situação']],
    body: r.topics.length ? r.topics.map((t) => [t.code, t.name, PILLARS[t.pillar], dim(t.impact), dim(t.financial), STATUS_LABELS[t.status]]) : [['', 'Nenhum tema cadastrado', '', '', '', '']],
    columnStyles: { 0: { cellWidth: 16 } },
  });
  if (r.questions?.length) {
    heading('Resultados por pergunta');
    const q = (d: QStats | null) => (d ? `${score(d.average)} (${d.valid}; NA ${score(naPctOf(d))}%)` : '—');
    tbl({
      ...table, startY: y, head: [['Pergunta', 'Público', 'Texto', 'Temas', 'Impacto', 'Financeira']],
      body: r.questions.map((x) => [x.externalId, x.group, x.text, `${x.topicCodes.join(', ') || '—'}${x.linkValidated ? '' : ' (vínculo pendente)'}`, q(x.impact), q(x.financial)]),
      columnStyles: { 0: { cellWidth: 18 }, 2: { cellWidth: 60 } },
    });
  }
  if (r.uncoveredTopics) {
    heading('Temas da matriz não contemplados na consulta');
    note(r.uncoveredTopics.length ? r.uncoveredTopics.map((t) => `${t.code} ${t.name}`).join('; ') : 'Todos os temas cadastrados aparecem em algum questionário.');
  }
  heading('Temas prioritários');
  tbl({ ...table, startY: y, head: [['Código', 'Tema', 'Situação']], body: r.priorities.length ? r.priorities.map((t) => [t.code, t.name, STATUS_LABELS[t.status]]) : [['', 'Nenhum tema acima do limite com dados suficientes', '']] });

  // ── Evidências documentais ──
  heading('Outras consultas e evidências documentais');
  tbl({
    ...table, startY: y, head: [['Data', 'Método', 'Registro', 'Público', 'Anexos']],
    body: r.consultations.length ? r.consultations.map((c) => [dayBr(c.date), r.methods[c.method] ?? c.method, `${c.title}${c.description ? ` — ${c.description}` : ''}`, c.groupName ?? '—', c.attachmentUrls.length ? String(c.attachmentUrls.length) : 'Sem anexo']) : [['', '', 'Nenhum registro', '', '']],
  });

  // ── Validação ──
  heading('Validação e aprovação da gestão');
  if (!r.validations.length) note('Validação ainda não registrada no sistema.');
  else {
    const names = new Map(r.topics.map((t) => [t.id, `${t.code} ${t.name}`]));
    tbl({
      ...table, startY: y, head: [['Data', 'Responsável', 'Decisão', 'Temas aprovados']],
      body: r.validations.map((x) => [dayBr(x.validatedAt), `${x.responsibleName}${x.responsibleRole ? ` (${x.responsibleRole})` : ''}`, x.decision, x.approvedTopics.map((id) => names.get(id) ?? id).join('; ') || '—']),
    });
  }

  // ── Planos ──
  heading('Planos de ação');
  tbl({
    ...table, startY: y, head: [['Tema', 'Ação', 'Prioridade', 'Responsável', 'Prazo', 'Status', 'Evidência']],
    body: r.actions.length ? r.actions.map((a) => [a.topic ? a.topic.code : '—', a.description, PRIORITY_LABEL[a.priority] ?? a.priority ?? '—', a.owner ?? '—', dayBr(a.dueDate), a.statusLabel, a.evidence ?? (a.evidenceUrls.length ? `${a.evidenceUrls.length} anexo(s)` : '—')]) : [['', 'Nenhum plano aprovado', '', '', '', '', '']],
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(`Materialidade ESG ${r.year} · página ${i} de ${pages}`, MARGIN, pageHeight - 6);
  }
  doc.save(`materialidade-esg-${r.year}.pdf`);
}
