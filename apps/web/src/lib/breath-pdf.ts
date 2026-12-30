import { format } from 'date-fns';
import { DECISION_LABEL, STATUS_LABEL, breathImage, byDriver, count, departureText, isOccurrence, mgL, needsDecision, resultText, type BreathDeparture, type BreathTest } from './breath';
import type { ExcelContext } from './excel-kit';
import { DANGER, MARGIN, MUTED, SOFT, TEXT, WARN, createPdf } from './pdf-kit';

const stamp = (iso: string) => format(new Date(iso), 'dd/MM/yyyy HH:mm');
const NOTICE = 'Dado sensível: uso restrito';

/** Relatório do período: totais, ocorrências e a tabela por motorista. */
export async function downloadBreathPdf(tests: BreathTest[], departures: BreathDeparture[], context: ExcelContext, now = new Date()): Promise<void> {
  const pdf = await createPdf('landscape');
  const over = count(tests, 'ACIMA');
  const missed = count(tests, 'NAO_REALIZADO');
  const pending = tests.filter(needsDecision).length;
  pdf.cover({
    kind: 'Saúde e segurança',
    title: 'Relatório de bafômetro',
    subtitle: [`Período: ${context.periodText}`, context.filtersText].filter(Boolean).join(' · '),
    highlights: [
      { label: 'Registros', value: tests.length.toLocaleString('pt-BR') },
      { label: 'Acima do limite', value: over.toLocaleString('pt-BR'), tone: over ? 'bad' : 'good' },
      { label: 'Esperam decisão', value: pending.toLocaleString('pt-BR'), tone: pending ? 'warn' : 'good' },
      { label: 'Saídas sem teste', value: departures.length.toLocaleString('pt-BR'), tone: departures.length ? 'bad' : 'good' },
    ],
    meta: [['Empresa', context.companyName], ['Período', context.periodText], ['Filtros', context.filtersText], ['Gerado em', format(now, 'dd/MM/yyyy HH:mm')], ['Gerado por', context.generatedBy]],
    notice: NOTICE,
  });

  let y = pdf.kpis([
    { label: 'Registros', value: tests.length.toLocaleString('pt-BR') },
    { label: 'Aprovados', value: count(tests, 'APROVADO').toLocaleString('pt-BR'), tone: 'good' },
    { label: 'Acima do limite', value: over.toLocaleString('pt-BR'), tone: over ? 'bad' : 'neutral' },
    { label: 'Não realizados', value: missed.toLocaleString('pt-BR'), tone: missed ? 'warn' : 'neutral' },
    { label: 'Esperam decisão', value: pending.toLocaleString('pt-BR'), tone: pending ? 'warn' : 'neutral' },
    { label: 'Saídas sem teste', value: departures.length.toLocaleString('pt-BR'), tone: departures.length ? 'bad' : 'neutral' },
  ], pdf.newPage());
  if (context.truncatedAt) {
    y = pdf.paragraph(`Relatório incompleto: só os ${context.truncatedAt.toLocaleString('pt-BR')} registros mais recentes estão aqui. Baixe períodos menores.`, y, { style: 'bold', color: DANGER });
  }

  const section = (title: string, head: string[], body: string[][], empty: string, statusColumn?: number) => {
    y = pdf.section(title, y, body.length ? `${body.length.toLocaleString('pt-BR')} ${body.length === 1 ? 'linha' : 'linhas'}` : undefined);
    y = pdf.table({
      startY: y,
      head: [head],
      body: body.length ? body : [[{ content: empty, colSpan: head.length, styles: { textColor: MUTED, fontStyle: 'italic' } }]],
      styles: { fontSize: 8 },
      didParseCell: (data) => {
        if (statusColumn == null || data.section !== 'body' || data.column.index !== statusColumn || !body.length) return;
        const text = String(data.cell.raw ?? '');
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = /acima|sem teste/i.test(text) ? DANGER : /não realizado|recus/i.test(text) ? WARN : TEXT;
      },
    }) + 2;
  };

  const occurrences = [
    ...tests.filter(isOccurrence).map((t) => ({
      at: t.testedAt,
      row: [stamp(t.testedAt), t.driver.name, STATUS_LABEL[t.status], resultText(t),
        [t.note, t.calibrationExpired ? 'Calibração do aparelho vencida.' : '', t.originalResult != null ? `Corrigido de ${mgL(t.originalResult)} por ${t.editedByName}: ${t.editNote}` : ''].filter(Boolean).join(' ') || '-',
        t.decision ? `${DECISION_LABEL[t.decision]} por ${t.decidedByName}: ${t.decisionNote}` : needsDecision(t) ? 'Pendente' : '-'],
    })),
    ...departures.map((d) => ({ at: d.startedAt, row: [stamp(d.startedAt), d.driver.name, departureText(d), '-', `Veículo ${d.vehicle.plate}`, '-'] })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  section('Ocorrências', ['Data e hora', 'Motorista', 'Situação', 'Resultado', 'Detalhe', 'Decisão do gestor'], occurrences.map((o) => o.row), 'Nenhuma ocorrência no período.', 2);
  section('Por motorista', ['Motorista', 'Matrícula', 'Contrato', 'Registros', 'Aprovados', 'Acima', 'Não realizados', 'Maior resultado', 'Último registro'],
    byDriver(tests, departures).map((d) => [d.driver.name, d.driver.matricula ?? '-', d.contracts || '-', String(d.total), String(d.approved), String(d.over), String(d.missed), d.max != null ? mgL(d.max) : '-', d.last ? stamp(d.last) : '-']),
    'Nenhum registro no período.');

  pdf.save(`bafometro-${format(now, 'yyyy-MM-dd')}.pdf`, { title: `Relatório de bafômetro · ${context.periodText}`, company: context.companyName, generatedBy: context.generatedBy, notice: NOTICE });
}

/** Imagem protegida como JPEG com fundo branco (a assinatura é PNG transparente). Falhou: o PDF diz que faltou. */
async function jpeg(id: string, kind: 'photo' | 'signature'): Promise<{ data: string; width: number; height: number } | null> {
  let url: string | null = null;
  try {
    url = await breathImage(id, kind);
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.8), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/** Comprovante de um teste: dados, foto do visor, assinatura, decisão e correção. */
export async function downloadBreathTestPdf(t: BreathTest, context: Pick<ExcelContext, 'companyName' | 'generatedBy'>, now = new Date()): Promise<void> {
  const [pdf, photo, signature] = await Promise.all([createPdf('portrait'), t.hasPhoto ? jpeg(t.id, 'photo') : null, t.hasSignature ? jpeg(t.id, 'signature') : null]);
  const { doc } = pdf;
  const width = pdf.W;
  const tone = t.status === 'APROVADO' ? 'good' : t.status === 'ACIMA' ? 'bad' : 'warn';
  pdf.cover({
    kind: 'Comprovante de teste',
    title: 'Teste de bafômetro',
    subtitle: `${t.driver.name}${t.driver.matricula ? ` · matrícula ${t.driver.matricula}` : ''}`,
    highlights: [
      { label: 'Situação', value: STATUS_LABEL[t.status], tone },
      { label: t.resultMgL != null ? 'Resultado' : 'Motivo', value: t.resultMgL != null ? mgL(t.resultMgL) : '—', tone },
      { label: 'Limite da empresa', value: mgL(t.limitMgL) },
    ],
    meta: [['Empresa', context.companyName], ['Contrato', t.contracts.join(', ')], ['Feito em', stamp(t.testedAt)], ['Aparelho', t.device?.label], ['Gerado em', format(now, 'dd/MM/yyyy HH:mm')], ['Gerado por', context.generatedBy]],
    notice: NOTICE,
  });
  const rows: [string, string][] = [
    ['Motorista', `${t.driver.name}${t.driver.matricula ? ` (matrícula ${t.driver.matricula})` : ''}`],
    ['Contrato', t.contracts.join(', ') || '-'],
    ['Situação', STATUS_LABEL[t.status]],
    [t.resultMgL != null ? 'Resultado' : 'Motivo', resultText(t)],
    ['Limite da empresa', mgL(t.limitMgL)],
    ['Aparelho', t.device ? `${t.device.label}${t.calibrationExpired ? ' (calibração vencida)' : ''}` : '-'],
    ['Nº do teste', t.testNumber ?? '-'],
    ['Feito em', stamp(t.testedAt)],
    ['Recebido em', stamp(t.receivedAt)],
    ...(t.note ? [['Observação', t.note] as [string, string]] : []),
    ...(t.originalResult != null ? [['Correção', `Valor original ${mgL(t.originalResult)}. Corrigido por ${t.editedByName} em ${stamp(t.editedAt!)}. Motivo: ${t.editNote}`] as [string, string]] : []),
    ...(t.decision ? [['Decisão do gestor', `${DECISION_LABEL[t.decision]} por ${t.decidedByName} em ${stamp(t.decidedAt!)}. ${t.decisionNote}`] as [string, string]] : needsDecision(t) ? [['Decisão do gestor', 'Pendente'] as [string, string]] : []),
  ];
  let y = pdf.facts(rows, pdf.section('Dados do teste', pdf.newPage()), 44) + 2;
  const picture = (title: string, expected: boolean, image: Awaited<ReturnType<typeof jpeg>>, maxHeight: number) => {
    if (!expected) return;
    y = pdf.section(title, pdf.ensure(y, maxHeight + 16));
    if (!image) {
      y = pdf.paragraph('A imagem não pôde ser carregada. Baixe o PDF de novo.', y, { color: MUTED, style: 'italic' }) + 4;
      return;
    }
    const scale = Math.min((width - MARGIN * 2 - 8) / image.width, maxHeight / image.height);
    doc.setFillColor(...SOFT).roundedRect(MARGIN, y, width - MARGIN * 2, image.height * scale + 8, 2, 2, 'F');
    doc.addImage(image.data, 'JPEG', MARGIN + 4, y + 4, image.width * scale, image.height * scale);
    y += image.height * scale + 14;
  };
  picture('Foto do visor ou comprovante', t.hasPhoto, photo, 80);
  picture(`Assinatura de ${t.driver.name}`, t.hasSignature, signature, 32);
  pdf.save(`teste-bafometro-${t.day}-${t.driver.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.pdf`, { title: `Teste de bafômetro · ${t.driver.name}`, company: context.companyName, generatedBy: context.generatedBy, notice: NOTICE });
}
