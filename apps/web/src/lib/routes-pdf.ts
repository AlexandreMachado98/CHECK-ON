import { format } from 'date-fns';
import { dayBr } from './electromechanical';
import { formatDateTime } from './checklist-pdf';
import { CHART, GOOD, GOOD_SOFT, INK, MARGIN, MUTED, NAVY, SIGNAL, TEXT, createPdf } from './pdf-kit';
import { NO_FRONT, frontOverview, km, sharedVans, type FrontBlock } from './routes-front';

export interface FrontPdfContext {
  companyName?: string | null;
  generatedBy?: string | null;
  /** "01/11/2026 a 30/11/2026". */
  periodText: string;
  /** Filtros ativos ("Contrato: X · Veículo: Y"), vazio se não há. */
  filtersText?: string;
}

const hhmm = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '-');

/** Nome do arquivo: km-por-frente-de-trabalho-2026-12-01.pdf (ou .csv). */
export function frontFileName(extension: 'pdf' | 'csv' | 'xlsx', today = new Date()): string {
  return `km-por-frente-de-trabalho-${format(today, 'yyyy-MM-dd')}.${extension}`;
}

/**
 * PDF do relatório de km por frente de trabalho, no layout do CHECK-ON: faixa verde com o título, cartões
 * de resumo, gráfico de barras do km por frente e, para cada frente, uma tabela por van com todos os registros.
 */
export async function downloadFrontPdf(blocks: FrontBlock[], context: FrontPdfContext) {
  const pdf = await createPdf('landscape');
  const { doc } = pdf;
  const F = pdf.font;
  const pageWidth = pdf.W;
  const contentWidth = pdf.width;
  const shared = sharedVans(blocks);
  const overview = frontOverview(blocks);

  // ── Capa ─────────────────────────────────────────────────────────────────
  pdf.cover({
    kind: 'Controle de km',
    title: 'Km por frente de trabalho',
    subtitle: [`Período: ${context.periodText}`, context.filtersText].filter(Boolean).join(' · '),
    highlights: [
      { label: 'Km rodados', value: km(overview.km) },
      { label: 'Viagens', value: km(overview.trips) },
      { label: 'Veículos usados', value: km(overview.vehicles) },
      { label: 'Frentes de trabalho', value: km(overview.fronts) },
    ],
    meta: [['Empresa', context.companyName], ['Período', context.periodText], ['Filtros', context.filtersText], ['Gerado em', formatDateTime(new Date().toISOString())], ['Gerado por', context.generatedBy]],
  });

  // ── Cartões de resumo ─────────────────────────────────────────────────────
  let y = pdf.kpis([
    { label: 'Km rodados', value: km(overview.km) },
    { label: 'Viagens', value: km(overview.trips) },
    { label: 'Veículos usados', value: km(overview.vehicles) },
    { label: 'Frentes de trabalho', value: km(overview.fronts) },
  ], pdf.newPage());

  // ── Gráfico: km por frente ────────────────────────────────────────────────
  y = pdf.section('Km por frente de trabalho', y) - 2;
  const shown = blocks.filter((b) => b.km > 0).slice(0, 8);
  const max = Math.max(1, ...shown.map((b) => b.km));
  const labelWidth = 70;
  const barArea = contentWidth - labelWidth - 28;
  doc.setFontSize(8.5);
  if (shown.length === 0) {
    doc.setFont(F, 'normal');
    doc.setTextColor(...MUTED);
    doc.text('Nenhum km encerrado no período.', MARGIN, y + 6);
    y += 10;
  }
  for (const block of shown) {
    y += 6.5;
    doc.setFont(F, 'normal');
    doc.setTextColor(...TEXT);
    const label = block.name.length > 38 ? `${block.name.slice(0, 37)}…` : block.name;
    doc.text(label, MARGIN, y);
    pdf.bar(MARGIN + labelWidth, y - 3.2, barArea, block.km / max, CHART, 4);
    doc.setFont(F, 'bold');
    doc.text(`${km(block.km)} km`, MARGIN + labelWidth + barArea + 3, y);
  }
  y += 8;

  // ── Uma seção por frente, com uma tabela por van ──────────────────────────
  const ensureSpace = (needed: number) => {
    y = pdf.ensure(y, needed);
  };

  for (const block of blocks) {
    ensureSpace(40);
    doc.setFillColor(...NAVY);
    doc.roundedRect(MARGIN, y, contentWidth, 8, 1.5, 1.5, 'F');
    doc.setFillColor(...SIGNAL);
    doc.rect(MARGIN, y + 1.5, 1, 5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont(F, 'bold');
    doc.setFontSize(10.5);
    doc.text(block.name === NO_FRONT ? NO_FRONT : `Frente: ${block.name}`, MARGIN + 3, y + 5.4);
    doc.setFont(F, 'normal');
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
      doc.setFont(F, 'bold');
      doc.setFontSize(9.5);
      doc.text(`Veículo ${vehicle.plate}${vehicle.prefix ? ` · ${vehicle.prefix}` : ''}`, MARGIN, y + 3);
      doc.setFont(F, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      const others = (shared.get(vehicle.plate) ?? []).filter((name) => name !== block.name);
      const note = [
        `${km(vehicle.km)} km  ·  ${vehicle.trips} ${vehicle.trips === 1 ? 'viagem' : 'viagens'}  ·  ${vehicle.days} ${vehicle.days === 1 ? 'dia' : 'dias'}`,
        others.length ? `Também usada em: ${others.join(', ')}` : '',
      ].filter(Boolean).join('   |   ');
      doc.text(note, pageWidth - MARGIN, y + 3, { align: 'right' });

      y = pdf.table({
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
        styles: { fontSize: 8 },
        headStyles: { fillColor: [241, 245, 249], textColor: INK },
        columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right', fontStyle: 'bold' } },
      });
    }

    // Total de km rodados na frente (soma de todas as vans), no fim da seção.
    ensureSpace(14);
    doc.setFillColor(...GOOD_SOFT);
    doc.setDrawColor(...GOOD);
    doc.roundedRect(MARGIN, y, contentWidth, 9, 1.5, 1.5, 'FD');
    doc.setFont(F, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TEXT);
    doc.text(`Total de km rodados - ${block.name}`, MARGIN + 3, y + 6);
    doc.setTextColor(...GOOD);
    doc.text(`${km(block.km)} km`, pageWidth - MARGIN - 3, y + 6, { align: 'right' });
    y += 16;
  }

  pdf.save(frontFileName('pdf'), { title: `Km por frente de trabalho · ${context.periodText}`, company: context.companyName, generatedBy: context.generatedBy });
}
