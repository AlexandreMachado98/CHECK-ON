import { format } from 'date-fns';
import type { jsPDF } from 'jspdf';
import { DECISION_LABEL, STATUS_LABEL, breathImage, byDriver, count, departureText, isOccurrence, mgL, needsDecision, resultText, type BreathDeparture, type BreathTest } from './breath';
import type { ExcelContext } from './excel-kit';

type Rgb = [number, number, number];
const BRAND: Rgb = [5, 150, 105];
const BRAND_DARK: Rgb = [4, 120, 87];
const BRAND_SOFT: Rgb = [236, 253, 245];
const TEXT: Rgb = [15, 23, 42];
const MUTED: Rgb = [100, 116, 139];
const LINE: Rgb = [226, 232, 240];
const DANGER: Rgb = [190, 18, 60];
const MARGIN = 14;
const stamp = (iso: string) => format(new Date(iso), 'dd/MM/yyyy HH:mm');

function banner(doc: jsPDF, title: string, subtitle: string, extra?: string) {
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND).rect(0, 0, width, 26, 'F');
  doc.setFillColor(...BRAND_DARK).rect(0, 26, width, 1.2, 'F');
  doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(9).text('CHECK-ON', width - MARGIN, 8, { align: 'right' });
  doc.setFontSize(17).text(title, MARGIN, 12);
  doc.setFont('helvetica', 'normal').setFontSize(10).text(subtitle, MARGIN, 19);
  if (extra) doc.setFontSize(8.5).text(extra, MARGIN, 23.5);
}

function footer(doc: jsPDF, generatedBy: string | null | undefined, now: Date) {
  const width = doc.internal.pageSize.getWidth();
  const y = doc.internal.pageSize.getHeight() - 7;
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED);
    doc.text(`Gerado pelo CHECK-ON em ${format(now, 'dd/MM/yyyy HH:mm')}${generatedBy ? ` por ${generatedBy}` : ''}. Dado sensível: uso restrito.`, MARGIN, y);
    doc.text(`Página ${page} de ${pages}`, width - MARGIN, y, { align: 'right' });
  }
}

/** Relatório do período: totais, ocorrências e a tabela por motorista. */
export async function downloadBreathPdf(tests: BreathTest[], departures: BreathDeparture[], context: ExcelContext, now = new Date()): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const width = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  banner(doc, 'Relatório de bafômetro', [context.companyName, `Período: ${context.periodText}`].filter(Boolean).join('  ·  '), context.filtersText);

  const cards: [string, number, boolean][] = [
    ['Registros', tests.length, false],
    ['Aprovados', count(tests, 'APROVADO'), false],
    ['Acima do limite', count(tests, 'ACIMA'), true],
    ['Não realizados', count(tests, 'NAO_REALIZADO'), true],
    ['Esperam decisão', tests.filter(needsDecision).length, true],
    ['Saídas sem teste', departures.length, true],
  ];
  const gap = 4;
  const card = (width - gap * (cards.length - 1)) / cards.length;
  cards.forEach(([label, value, warn], i) => {
    const x = MARGIN + i * (card + gap);
    doc.setFillColor(...BRAND_SOFT).setDrawColor(...LINE).roundedRect(x, 33, card, 17, 2, 2, 'FD');
    doc.setTextColor(...MUTED).setFont('helvetica', 'normal').setFontSize(7).text(label.toUpperCase(), x + 3, 39);
    doc.setTextColor(...(warn && value ? DANGER : TEXT)).setFont('helvetica', 'bold').setFontSize(15).text(value.toLocaleString('pt-BR'), x + 3, 47);
  });
  let y = 58;
  if (context.truncatedAt) {
    doc.setTextColor(...DANGER).setFont('helvetica', 'bold').setFontSize(9);
    doc.text(`Relatório incompleto: só os ${context.truncatedAt.toLocaleString('pt-BR')} registros mais recentes estão aqui. Baixe períodos menores.`, MARGIN, y);
    y += 7;
  }

  const section = (title: string, head: string[], body: string[][], empty: string) => {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = MARGIN + 4;
    }
    doc.setTextColor(...TEXT).setFont('helvetica', 'bold').setFontSize(11).text(title, MARGIN, y);
    autoTable(doc, {
      startY: y + 3,
      margin: { left: MARGIN, right: MARGIN, bottom: 14 },
      head: [head],
      body: body.length ? body : [[{ content: empty, colSpan: head.length }]],
      styles: { fontSize: 8, cellPadding: 1.8, textColor: TEXT, lineColor: LINE, lineWidth: 0.1 },
      headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    y = lastY() + 10;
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
  section('Ocorrências', ['Data e hora', 'Motorista', 'Situação', 'Resultado', 'Detalhe', 'Decisão do gestor'], occurrences.map((o) => o.row), 'Nenhuma ocorrência no período.');
  section('Por motorista', ['Motorista', 'Matrícula', 'Contrato', 'Registros', 'Aprovados', 'Acima', 'Não realizados', 'Maior resultado', 'Último registro'],
    byDriver(tests, departures).map((d) => [d.driver.name, d.driver.matricula ?? '-', d.contracts || '-', String(d.total), String(d.approved), String(d.over), String(d.missed), d.max != null ? mgL(d.max) : '-', d.last ? stamp(d.last) : '-']),
    'Nenhum registro no período.');

  footer(doc, context.generatedBy, now);
  doc.save(`bafometro-${format(now, 'yyyy-MM-dd')}.pdf`);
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
  const [{ jsPDF }, { default: autoTable }, photo, signature] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), t.hasPhoto ? jpeg(t.id, 'photo') : null, t.hasSignature ? jpeg(t.id, 'signature') : null,
  ]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  banner(doc, 'Teste de bafômetro', [context.companyName, stamp(t.testedAt)].filter(Boolean).join('  ·  '));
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
  autoTable(doc, {
    startY: 34, margin: { left: MARGIN, right: MARGIN }, body: rows, theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 2.2, textColor: TEXT, lineColor: LINE },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 44, fillColor: BRAND_SOFT } },
  });
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;
  const picture = (title: string, expected: boolean, image: Awaited<ReturnType<typeof jpeg>>, maxHeight: number) => {
    if (!expected) return;
    if (y + maxHeight + 8 > height - 14) {
      doc.addPage();
      y = MARGIN + 4;
    }
    doc.setTextColor(...TEXT).setFont('helvetica', 'bold').setFontSize(11).text(title, MARGIN, y);
    y += 4;
    if (!image) {
      doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED).text('A imagem não pôde ser carregada. Baixe o PDF de novo.', MARGIN, y + 3);
      y += 12;
      return;
    }
    const scale = Math.min((width - MARGIN * 2) / image.width, maxHeight / image.height);
    doc.addImage(image.data, 'JPEG', MARGIN, y, image.width * scale, image.height * scale);
    y += image.height * scale + 9;
  };
  picture('Foto do visor ou comprovante', t.hasPhoto, photo, 80);
  picture(`Assinatura de ${t.driver.name}`, t.hasSignature, signature, 32);
  footer(doc, context.generatedBy, now);
  doc.save(`teste-bafometro-${t.day}-${t.driver.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.pdf`);
}
