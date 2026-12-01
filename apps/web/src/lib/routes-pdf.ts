import { format } from 'date-fns';
import { dayBr } from './electromechanical';
import { formatDateTime } from './checklist-pdf';
import { NO_FRONT, frontOverview, km, sharedVans, type FrontBlock } from './routes-front';

export interface FrontPdfContext {
  companyName?: string | null;
  generatedBy?: string | null;
  /** "01/11/2026 a 30/11/2026". */
  periodText: string;
  /** Filtros ativos ("Contrato: X · Veículo: Y"), vazio se não há. */
  filtersText?: string;
}

type Rgb = [number, number, number];
const BRAND: Rgb = [5, 150, 105];
const BRAND_DARK: Rgb = [4, 120, 87];
const BRAND_SOFT: Rgb = [236, 253, 245];
const TEXT: Rgb = [15, 23, 42];
const MUTED: Rgb = [100, 116, 139];
const LINE: Rgb = [226, 232, 240];
const MARGIN = 14;

const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '-');

/** Nome do arquivo: km-por-frente-de-trabalho-2026-12-01.pdf (ou .csv). */
export function frontFileName(extension: 'pdf' | 'csv', today = new Date()): string {
  return `km-por-frente-de-trabalho-${format(today, 'yyyy-MM-dd')}.${extension}`;
}

/**
 * PDF do relatório de km por frente de trabalho, no layout do CHECK-ON: faixa verde com o título, cartões
 * de resumo, gráfico de barras do km por frente e, para cada frente, uma tabela por van com todos os registros.
 */
export async function downloadFrontPdf(blocks: FrontBlock[], context: FrontPdfContext) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN * 2;
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? MARGIN;
  const shared = sharedVans(blocks);
  const overview = frontOverview(blocks);

  // ── Faixa do topo ─────────────────────────────────────────────────────────
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(...BRAND_DARK);
  doc.rect(0, 26, pageWidth, 1.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('CHECK-ON', pageWidth - MARGIN, 8, { align: 'right' });
  doc.setFontSize(17);
  doc.text('Relatório de km por frente de trabalho', MARGIN, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text([context.companyName, `Período: ${context.periodText}`].filter(Boolean).join('  ·  '), MARGIN, 19);
  if (context.filtersText) {
    doc.setFontSize(8.5);
    doc.text(context.filtersText, MARGIN, 23.5);
  }

  // ── Cartões de resumo ─────────────────────────────────────────────────────
  const cards: [string, string][] = [
    ['Km rodados', km(overview.km)],
    ['Viagens', km(overview.trips)],
    ['Veículos usados', km(overview.vehicles)],
    ['Frentes de trabalho', km(overview.fronts)],
  ];
  const gap = 4;
  const cardWidth = (contentWidth - gap * (cards.length - 1)) / cards.length;
  cards.forEach(([label, value], index) => {
    const x = MARGIN + index * (cardWidth + gap);
    doc.setFillColor(...BRAND_SOFT);
    doc.setDrawColor(...LINE);
    doc.roundedRect(x, 33, cardWidth, 17, 2, 2, 'FD');
    doc.setTextColor(...MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(label.toUpperCase(), x + 4, 39);
    doc.setTextColor(...TEXT);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(value, x + 4, 47);
  });

  // ── Gráfico: km por frente ────────────────────────────────────────────────
  let y = 58;
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Km por frente de trabalho', MARGIN, y);
  y += 3;
  const shown = blocks.filter((b) => b.km > 0).slice(0, 8);
  const max = Math.max(1, ...shown.map((b) => b.km));
  const labelWidth = 70;
  const barArea = contentWidth - labelWidth - 28;
  doc.setFontSize(8.5);
  if (shown.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...MUTED);
    doc.text('Nenhum km encerrado no período.', MARGIN, y + 6);
    y += 10;
  }
  for (const block of shown) {
    y += 6.5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT);
    const label = block.name.length > 38 ? `${block.name.slice(0, 37)}…` : block.name;
    doc.text(label, MARGIN, y);
    doc.setFillColor(...LINE);
    doc.roundedRect(MARGIN + labelWidth, y - 3.4, barArea, 4.4, 1, 1, 'F');
    doc.setFillColor(...BRAND);
    doc.roundedRect(MARGIN + labelWidth, y - 3.4, Math.max(1.5, (block.km / max) * barArea), 4.4, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.text(`${km(block.km)} km`, MARGIN + labelWidth + barArea + 3, y);
  }
  y += 8;

  // ── Uma seção por frente, com uma tabela por van ──────────────────────────
  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 14) {
      doc.addPage();
      y = MARGIN;
    }
  };

  for (const block of blocks) {
    ensureSpace(40);
    doc.setFillColor(...BRAND);
    doc.roundedRect(MARGIN, y, contentWidth, 8, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(block.name === NO_FRONT ? NO_FRONT : `Frente: ${block.name}`, MARGIN + 3, y + 5.4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const totals = [
      block.contract ? `Contrato ${block.contract}` : '',
      `${km(block.km)} km`,
      `${block.trips} ${block.trips === 1 ? 'viagem' : 'viagens'}`,
      `${block.vehicles.length} ${block.vehicles.length === 1 ? 'veículo' : 'veículos'}`,
      `${block.drivers} ${block.drivers === 1 ? 'motorista' : 'motoristas'}`,
    ].filter(Boolean).join('  ·  ');
    doc.text(totals, pageWidth - MARGIN - 3, y + 5.4, { align: 'right' });
    y += 11;

    for (const vehicle of block.vehicles) {
      ensureSpace(26);
      doc.setTextColor(...TEXT);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(`Veículo ${vehicle.plate}${vehicle.prefix ? ` · ${vehicle.prefix}` : ''}`, MARGIN, y + 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      const others = (shared.get(vehicle.plate) ?? []).filter((name) => name !== block.name);
      const note = [
        `${km(vehicle.km)} km  ·  ${vehicle.trips} ${vehicle.trips === 1 ? 'viagem' : 'viagens'}  ·  ${vehicle.days} ${vehicle.days === 1 ? 'dia' : 'dias'}`,
        others.length ? `Também usada em: ${others.join(', ')}` : '',
      ].filter(Boolean).join('   |   ');
      doc.text(note, pageWidth - MARGIN, y + 3, { align: 'right' });

      autoTable(doc, {
        startY: y + 5,
        head: [['Data', 'Saída', 'Chegada', 'Motorista', 'Destino', 'Km inicial', 'Km final', 'Km rodado']],
        body: vehicle.legs.map((r) => [
          dayBr(r.day),
          hhmm(r.startedAt),
          hhmm(r.endedAt),
          r.driver.name,
          `${r.kind === 'IDA' ? 'Ida' : 'Volta'}: ${r.routeLabel}`,
          String(r.startKm),
          r.endKm == null ? 'em andamento' : String(r.endKm),
          r.kmDriven == null ? '-' : km(r.kmDriven),
        ]),
        theme: 'grid',
        styles: { fontSize: 8, textColor: TEXT, cellPadding: 1.6, lineColor: LINE, lineWidth: 0.1 },
        headStyles: { fillColor: [241, 245, 249], textColor: TEXT, fontStyle: 'bold' },
        columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right', fontStyle: 'bold' } },
        margin: { left: MARGIN, right: MARGIN, bottom: 14 },
      });
      y = lastY() + 6;
    }

    // Total de km rodados na frente (soma de todas as vans), no fim da seção.
    ensureSpace(14);
    doc.setFillColor(...BRAND_SOFT);
    doc.setDrawColor(...BRAND);
    doc.roundedRect(MARGIN, y, contentWidth, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TEXT);
    doc.text(`Total de km rodados - ${block.name}`, MARGIN + 3, y + 6);
    doc.setTextColor(...BRAND_DARK);
    doc.text(`${km(block.km)} km`, pageWidth - MARGIN - 3, y + 6, { align: 'right' });
    y += 16;
  }

  // ── Rodapé em todas as páginas ────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  const footer = `Gerado em ${formatDateTime(new Date().toISOString())}${context.generatedBy ? ` por ${context.generatedBy}` : ''}  ·  CHECK-ON`;
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.line(MARGIN, pageHeight - 10, pageWidth - MARGIN, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(footer, MARGIN, pageHeight - 5.5);
    doc.text(`Página ${page} de ${pages}`, pageWidth - MARGIN, pageHeight - 5.5, { align: 'right' });
  }
  doc.save(frontFileName('pdf'));
}
