// ─── Relatório do Censo de Diversidade e Inclusão (PDF e Excel) ─────────────
//
// Só dados reais e consolidados (com a supressão de grupos pequenos já aplicada pela API). Sem respostas
// individuais. Seções sem registro aparecem como "não registrado", nunca preenchidas.

import { isoDayBr } from './esg';
import { QUESTION_TYPES, dayBr, opportunities, pctText, ppText, type CensusDetail, type CensusHistory, type CensusResults, type Distribution, type HistoryPoint, type Rate } from './census';
import { downloadXlsx, type XlsxValue } from './esg-excel';

export interface CensusReport {
  organization: { name: string; cnpj: string | null } | null;
  logoUrl: string | null;
  census: CensusDetail;
  results: CensusResults;
  history: CensusHistory;
  evidences: { id: string; kind: string; title: string; description: string | null; date: string; attachmentUrls: string[] }[];
  actions: { id: string; indicator: string | null; opportunity: string | null; description: string; objective: string | null; goal: string | null; owner: string | null; dueDate: string | null; priority: string; status: string; evidence: string | null; evidenceUrls: string[]; effectiveness: string | null }[];
  labels: { evidence: Record<string, string>; priority: Record<string, string>; status: Record<string, string> };
}

const BRAND: [number, number, number] = [5, 150, 105];
const TEXT: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const BAR: [number, number, number] = [37, 125, 224];
const M = 14;

const OBJECTIVE = 'Conhecer o perfil de diversidade dos colaboradores e a percepção sobre respeito, inclusão, igualdade de oportunidades e canais de denúncia, para orientar ações de diversidade e inclusão e compor a análise ESG.';
const rateText = (r: Rate | null) => (!r ? 'Pergunta não aplicada' : r.insufficient ? `Dados insuficientes (${r.valid} válidas)` : r.suppressed ? `Oculto: grupo com menos do mínimo de pessoas (${r.valid} válidas; ${r.abstentions} abstenções)` : `${pctText(r.pct)} (${r.numerator} de ${r.valid} válidas; ${r.abstentions} abstenções)`);

function methodology(r: CensusResults): string[] {
  return [
    'Participação voluntária e anônima, pelo link público (celular, sem login). Não são coletados nome, CPF, matrícula, telefone ou e-mail; as respostas não são ligadas ao cadastro, ao aparelho nem ao IP (só o dia do envio).',
    `Resultados apenas consolidados. Grupos com menos de ${r.k} pessoas ficam ocultos, inclusive no cruzamento com lideranças, com supressão complementar quando o total permitiria deduzir o oculto. Sem dados suficientes, o indicador aparece como "dados insuficientes".`,
    'Respostas em branco e "Prefiro não responder" não entram como negativas: ficam como abstenções e fora do denominador.',
    'Taxa de participação estimada = respostas válidas ÷ colaboradores elegíveis × 100 (link público sem participação única verificável; o mesmo navegador não envia duas vezes).',
    'Índices de inclusão e de igualdade = ("Concordo totalmente" + "Concordo parcialmente") ÷ respostas válidas da pergunta × 100. Relatos de discriminação e conhecimento dos canais = respostas "Sim" ÷ válidas × 100 (conhecimento parcial à parte).',
    'Em múltipla escolha, cada alternativa é calculada sobre os respondentes válidos e a soma pode passar de 100%. Comparações entre anos só com a mesma pergunta e alternativas; diferenças em pontos percentuais.',
  ];
}

async function imageData(url: string): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const blob = await (await fetch(url)).blob();
    const data = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.onerror = rej; fr.readAsDataURL(blob); });
    const size = await new Promise<{ w: number; h: number }>((res, rej) => { const img = new Image(); img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight }); img.onerror = rej; img.src = data; });
    return { data, ...size };
  } catch {
    return null;
  }
}

/** sentAt: data de envio informada na tela (AAAA-MM-DD); a hora real da geração também sai, para rastreabilidade. */
export async function downloadCensusPdf(r: CensusReport, sentAt: string): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const res = r.results;
  const c = r.census;
  let y = 0;
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? M;
  const table = { margin: { left: M, right: M }, styles: { fontSize: 8, cellPadding: 1.4, textColor: TEXT }, headStyles: { fillColor: BRAND, textColor: [255, 255, 255] as [number, number, number] } };
  const tbl = (opts: Parameters<typeof autoTable>[1]) => { autoTable(doc, opts); y = lastY(); };
  const ensure = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const heading = (t: string) => { y += 7; ensure(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...BRAND); doc.text(t, M, y); y += 3; };
  const note = (t: string, size = 9) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(...TEXT);
    const lines = doc.splitTextToSize(t, W - 2 * M) as string[];
    ensure(lines.length * 4.2 + 2); doc.text(lines, M, y + 4); y += lines.length * 4.2 + 2;
  };
  const bars = (title: string, d: Distribution | null) => {
    if (!d) return;
    ensure(12);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...TEXT); doc.text(title, M, y + 5); y += 7;
    if (d.insufficient) { note(`Dados insuficientes (${d.valid} respostas válidas; mínimo ${res.k}).`); return; }
    for (const i of d.items) {
      ensure(6);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...TEXT);
      doc.text((doc.splitTextToSize(i.label, 60) as string[])[0], M, y + 3.5);
      if (!i.suppressed) { doc.setFillColor(...BAR); doc.rect(M + 62, y + 0.8, Math.max(0.5, ((i.pct ?? 0) / 100) * 90), 3.2, 'F'); }
      doc.setTextColor(...MUTED);
      doc.text(i.suppressed ? `oculto (<${res.k})` : `${i.count} · ${pctText(i.pct)}`, M + 156, y + 3.5);
      y += 5;
    }
    doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text(`Base: ${d.valid} válidas de ${d.respondents}; ${d.abstentions} abstenções.${d.multi ? ' Múltipla escolha: a soma pode passar de 100%.' : ''}`, M, y + 3); y += 6;
  };

  // ── Capa ──
  const logo = r.logoUrl ? await imageData(r.logoUrl) : null;
  y = 40;
  if (logo) {
    const maxW = 70, maxH = 35;
    const scale = Math.min(maxW / logo.w, maxH / logo.h);
    const w = logo.w * scale, h = logo.h * scale;
    try { doc.addImage(logo.data, (W - w) / 2, y, w, h); y += h + 12; } catch { y += 4; }
  }
  doc.setTextColor(...TEXT); doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  for (const line of doc.splitTextToSize(c.title, W - 40) as string[]) { doc.text(line, W / 2, y + 10, { align: 'center' }); y += 9; }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
  doc.text('Relatório do Censo de Diversidade e Inclusão', W / 2, y + 14, { align: 'center' });
  doc.text(`Ano de referência: ${c.referenceYear}${c.unitName ? ` · ${c.unitName}` : ''}`, W / 2, y + 22, { align: 'center' });
  doc.text(`${r.organization?.name ?? ''}${r.organization?.cnpj ? ` · CNPJ ${r.organization.cnpj}` : ''}`, W / 2, y + 30, { align: 'center' });
  doc.setFontSize(9); doc.setTextColor(...MUTED);
  doc.setFontSize(11); doc.setTextColor(...TEXT);
  doc.text(`Data de envio: ${isoDayBr(sentAt)}`, W / 2, H - 28, { align: 'center' });
  doc.setFontSize(8); doc.setTextColor(...MUTED);
  doc.text(`Gerado pelo sistema em ${new Date().toLocaleString('pt-BR')}`, W / 2, H - 21, { align: 'center' });

  doc.addPage(); y = M;
  heading('Objetivo do censo'); note(c.description ? `${OBJECTIVE}\n\nOrientações aos participantes: ${c.description}` : OBJECTIVE);
  heading('Metodologia'); for (const m of methodology(res)) note(`• ${m}`);
  if (c.dpoApprovedAt) note(`Tratamento dos dados validado por ${c.dpoName}${c.dpoRole ? ` (${c.dpoRole})` : ''} em ${dayBr(c.dpoApprovedAt)}.`);
  heading('Período de aplicação e participação');
  tbl({ ...table, startY: y + 1, theme: 'plain', body: [
    ['Período', `${c.startsAt ? dayBr(c.startsAt) : dayBr(c.publishedAt)} a ${c.endsAt ? dayBr(c.endsAt) : c.closedAt ? dayBr(c.closedAt) : 'em andamento'}`],
    ['Situação', c.status === 'CLOSED' ? 'Encerrado' : c.status === 'PUBLISHED' ? 'Publicado' : 'Rascunho'],
    ['Colaboradores elegíveis', c.eligibleCount != null ? String(c.eligibleCount) : 'Não informado'],
    ['Participação registrada', `${res.responses} respostas válidas`],
    ['Taxa de participação estimada', res.participation.pct != null ? pctText(res.participation.pct) : 'Não calculada (elegíveis não informados)'],
  ], columnStyles: { 0: { cellWidth: 55, fontStyle: 'bold', textColor: MUTED } } });

  heading('Resultados consolidados');
  if (res.insufficient) note(`Dados insuficientes: ${res.responses} respostas (mínimo ${res.k}). Nenhum resultado é exibido.`);
  tbl({ ...table, startY: y + 1, head: [['Indicador', 'Resultado']], body: [
    ['Índice de inclusão', rateText(res.indicators.inclusion)],
    ['Índice de igualdade de oportunidades', rateText(res.indicators.equality)],
    ['Relatos de discriminação (sofridos ou presenciados)', rateText(res.indicators.discrimination)],
    ['Conhecimento dos canais de denúncia', rateText(res.indicators.channels)],
    ['Conhecimento parcial dos canais', rateText(res.indicators.channelsPartial)],
    ['Pessoas com deficiência', rateText(res.indicators.pcd)],
  ], columnStyles: { 0: { cellWidth: 80 } } });

  heading('Gráficos e indicadores de diversidade');
  bars('Gênero', res.diversity.gender); bars('Faixa etária', res.diversity.age); bars('Cor ou raça', res.diversity.race);
  bars('Pessoas com deficiência', res.diversity.pcd); bars('Escolaridade', res.diversity.education); bars('Área de atuação', res.diversity.area);
  bars('Ocupação de cargos de liderança', res.diversity.leadership);
  if (res.leadership) {
    if (res.leadership.leaders == null) note(`Cruzamento com lideranças oculto: menos de ${res.k} lideranças responderam.`);
    else { bars('Gênero entre as lideranças', res.leadership.gender); bars('Cor ou raça entre as lideranças', res.leadership.race); }
  }
  bars('Ações de melhoria solicitadas', res.suggestions);

  heading('Comparação com períodos anteriores');
  const rows = ([['Participação estimada', r.history.participation], ['Índice de inclusão', r.history.inclusion], ['Igualdade de oportunidades', r.history.equality], ['Relatos de discriminação', r.history.discrimination], ['Canais de denúncia', r.history.channels], ['Pessoas com deficiência', r.history.pcd]] as [string, HistoryPoint[]][])
    .flatMap(([label, pts]) => pts.map((p) => [label, `${p.year} · ${p.title}`, pctText(p.value), p.comparable ? ppText(p.diffPP) : p.note ?? 'primeira aplicação']));
  if (r.history.applications.length < 2) note('Sem aplicação anterior para comparar.');
  else tbl({ ...table, startY: y + 1, head: [['Indicador', 'Aplicação', 'Valor', 'Diferença']], body: rows });

  heading('Oportunidades de melhoria');
  const ops = res.insufficient ? [] : opportunities(res);
  note(ops.length ? ops.map((o) => `• ${o}`).join('\n') : res.insufficient ? 'Sem dados suficientes para apontar oportunidades.' : 'Nenhum indicador abaixo das referências.');

  heading('Planos de ação');
  if (!r.actions.length) note('Nenhum plano de ação registrado para este censo.');
  else tbl({ ...table, startY: y + 1, head: [['Indicador', 'Ação', 'Responsável', 'Prazo', 'Prioridade', 'Situação', 'Evidência / eficácia']], body: r.actions.map((a) => [a.indicator ?? '—', a.description, a.owner ?? '—', dayBr(a.dueDate), r.labels.priority[a.priority] ?? a.priority, r.labels.status[a.status] ?? a.status, [a.evidence, a.evidenceUrls.length ? `${a.evidenceUrls.length} anexo(s)` : null, a.effectiveness ? `Eficácia: ${a.effectiveness}` : null].filter(Boolean).join('\n') || '—']) });

  heading('Evidências da divulgação e complementares');
  if (!r.evidences.length) note('Nenhuma evidência registrada.');
  else tbl({ ...table, startY: y + 1, head: [['Data', 'Tipo', 'Registro', 'Anexos']], body: r.evidences.map((e) => [dayBr(e.date), r.labels.evidence[e.kind] ?? e.kind, `${e.title}${e.description ? ` — ${e.description}` : ''}`, e.attachmentUrls.length ? String(e.attachmentUrls.length) : 'sem anexo']) });

  heading('Responsável pela análise');
  note(c.analystName ? `${c.analystName}${c.analysisSummary ? `: ${c.analysisSummary}` : ''}` : 'Não registrado.');
  heading('Validação da gestão');
  note(c.validatedAt ? `${c.validatedByName}${c.validationRole ? ` (${c.validationRole})` : ''} em ${dayBr(c.validatedAt)}: ${c.validationDecision}` : 'Validação da gestão ainda não registrada.');

  heading('Questionário aplicado');
  tbl({ ...table, startY: y + 1, head: [['ID', 'Seção', 'Pergunta', 'Tipo', 'Alternativas']], body: c.questions.map((q) => [q.externalId, q.section, q.text, QUESTION_TYPES[q.type], q.options.join(' | ')]), columnStyles: { 0: { cellWidth: 14 }, 2: { cellWidth: 55 } } });

  const pages = doc.getNumberOfPages();
  for (let i = 2; i <= pages; i++) { doc.setPage(i); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text(`${c.title} · página ${i} de ${pages}`, M, H - 6); }
  doc.save(`censo-diversidade-${c.referenceYear}.pdf`);
}

export async function downloadCensusXlsx(r: CensusReport, sentAt: string): Promise<void> {
  const res = r.results;
  const c = r.census;
  const n = (v: number | null | undefined): XlsxValue => (v == null ? null : v);
  const rate = (label: string, x: Rate | null): XlsxValue[] => [label, !x || x.insufficient ? 'Dados insuficientes' : x.suppressed ? `Oculto (grupo < ${res.k})` : n(x.pct), x && !x.suppressed ? n(x.numerator) : null, x?.valid ?? null, x?.abstentions ?? null];
  await downloadXlsx(`censo-diversidade-${c.referenceYear}`, [
    { name: 'Resumo', rows: [
      ['Item', 'Valor'], ['Data de envio', isoDayBr(sentAt)], ['Gerado pelo sistema em', new Date().toLocaleString('pt-BR')], ['Empresa', r.organization?.name ?? ''], ['Censo', c.title], ['Ano de referência', c.referenceYear], ['Unidade', c.unitName ?? ''],
      ['Período', `${c.startsAt ? dayBr(c.startsAt) : dayBr(c.publishedAt)} a ${c.endsAt ? dayBr(c.endsAt) : c.closedAt ? dayBr(c.closedAt) : 'em andamento'}`],
      ['Elegíveis', n(c.eligibleCount)], ['Respostas válidas', res.responses], ['Participação estimada (%)', n(res.participation.pct)], ['Grupo mínimo exibido', res.k],
      ['Objetivo', OBJECTIVE], ['Metodologia', methodology(res).join(' ')],
      ['Validação do DPO', c.dpoApprovedAt ? `${c.dpoName} em ${dayBr(c.dpoApprovedAt)}` : 'Não registrada'],
      ['Responsável pela análise', c.analystName ?? 'Não registrado'],
      ['Validação da gestão', c.validatedAt ? `${c.validatedByName} em ${dayBr(c.validatedAt)}: ${c.validationDecision}` : 'Não registrada'],
    ] },
    { name: 'Indicadores', rows: [['Indicador', '%', 'Numerador', 'Respostas válidas', 'Abstenções'],
      rate('Índice de inclusão', res.indicators.inclusion), rate('Igualdade de oportunidades', res.indicators.equality), rate('Relatos de discriminação', res.indicators.discrimination),
      rate('Conhecem os canais de denúncia', res.indicators.channels), rate('Conhecem parcialmente', res.indicators.channelsPartial), rate('Pessoas com deficiência', res.indicators.pcd)] },
    { name: 'Distribuições', rows: [['Pergunta', 'Alternativa', 'Quantidade', '%', 'Válidas', 'Abstenções', 'Observação'],
      ...res.questions.filter((q) => q.dist).flatMap((q) => q.dist!.insufficient
        ? [[`${q.externalId} ${q.text}`, '', null, null, q.dist!.valid, q.dist!.abstentions, 'Dados insuficientes']]
        : q.dist!.items.map((i) => [`${q.externalId} ${q.text}`, i.label, i.suppressed ? null : i.count, i.suppressed ? null : i.pct, q.dist!.valid, q.dist!.abstentions, i.suppressed ? `Oculto (grupo < ${res.k})` : q.dist!.multi ? 'Múltipla escolha' : ''])),
    ] },
    { name: 'Histórico', rows: [['Indicador', 'Ano', 'Aplicação', '%', 'Diferença (p.p.)', 'Observação'],
      ...([['Participação estimada', r.history.participation], ['Inclusão', r.history.inclusion], ['Igualdade', r.history.equality], ['Discriminação', r.history.discrimination], ['Canais de denúncia', r.history.channels], ['PcD', r.history.pcd]] as [string, HistoryPoint[]][])
        .flatMap(([l, pts]) => pts.map((p) => [l, p.year, p.title, n(p.value), n(p.diffPP), p.note ?? ''])),
    ] },
    { name: 'Planos de ação', rows: [['Indicador', 'Oportunidade', 'Ação', 'Objetivo', 'Meta', 'Responsável', 'Prazo', 'Prioridade', 'Situação', 'Evidência', 'Eficácia'],
      ...r.actions.map((a) => [a.indicator, a.opportunity, a.description, a.objective, a.goal, a.owner, dayBr(a.dueDate), r.labels.priority[a.priority] ?? a.priority, r.labels.status[a.status] ?? a.status, a.evidence, a.effectiveness])] },
    { name: 'Evidências', rows: [['Data', 'Tipo', 'Título', 'Descrição', 'Anexos'], ...r.evidences.map((e) => [dayBr(e.date), r.labels.evidence[e.kind] ?? e.kind, e.title, e.description, e.attachmentUrls.length])] },
    { name: 'Questionário', rows: [['pergunta_id', 'Seção', 'Pergunta', 'Tipo', 'Alternativas', 'Indicador'], ...c.questions.map((q) => [q.externalId, q.section, q.text, QUESTION_TYPES[q.type], q.options.join(' | '), q.indicator])] },
  ]);
}
