// ─── Visual dos PDFs do portal ───────────────────────────────────────────────
//
// Todos os PDFs baixados saem no mesmo padrão: capa com a marca, a fonte Inter embutida (os arquivos ficam em
// /public/fonts, licença OFL), cabeçalho e rodapé em cada página, cartões de números e tabelas com o mesmo tema.
// As bibliotecas e as fontes só carregam quando a pessoa pede o arquivo; sem as fontes, o PDF sai em Helvetica.

import type { jsPDF } from 'jspdf';
import type { UserOptions } from 'jspdf-autotable';

export type Rgb = [number, number, number];

/** Cores da marca (as mesmas do portal: trilho azul-marinho e o amarelo de sinalização). */
export const INK: Rgb = [11, 18, 32];
export const NAVY: Rgb = [20, 29, 45];
export const NAVY_LINE: Rgb = [36, 48, 70];
export const SIGNAL: Rgb = [245, 183, 0];
export const TEXT: Rgb = [15, 23, 42];
export const MUTED: Rgb = [100, 116, 139];
export const LINE: Rgb = [226, 232, 240];
export const SOFT: Rgb = [241, 245, 249];
export const ZEBRA: Rgb = [248, 250, 252];
export const GOOD: Rgb = [4, 120, 87];
export const GOOD_SOFT: Rgb = [236, 253, 245];
export const DANGER: Rgb = [190, 18, 60];
export const DANGER_SOFT: Rgb = [255, 241, 242];
export const WARN: Rgb = [180, 83, 9];
export const WARN_SOFT: Rgb = [255, 251, 235];
export const CHART: Rgb = [37, 99, 235];
export const CHART_TRACK: Rgb = [226, 232, 240];
const ON_DARK: Rgb = [203, 213, 225];
const ON_DARK_MUTED: Rgb = [120, 134, 158];

export type Tone = 'good' | 'bad' | 'warn' | 'neutral';
const TONE: Record<Tone, Rgb> = { good: GOOD, bad: DANGER, warn: WARN, neutral: TEXT };
const TONE_ON_DARK: Record<Tone, Rgb> = { good: [52, 211, 153], bad: [251, 113, 133], warn: SIGNAL, neutral: [255, 255, 255] };

export const MARGIN = 14;
/** Onde o conteúdo começa e termina em cada página (abaixo do cabeçalho e acima do rodapé). */
export const CONTENT_TOP = 22;
export const CONTENT_BOTTOM = 16;

type Fonts = Record<'normal' | 'bold' | 'italic' | 'bolditalic' | 'heavy' | 'semi', string>;
const FONT_FILES: Record<keyof Fonts, string> = {
  normal: 'Inter-Regular', bold: 'Inter-Bold', italic: 'Inter-Italic', bolditalic: 'Inter-BoldItalic', heavy: 'Inter-ExtraBold', semi: 'Inter-SemiBold',
};
let fontsPromise: Promise<Fonts | null> | null = null;

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** As fontes vêm uma vez por sessão; falhou (sem rede), o PDF sai em Helvetica. */
function loadFonts(): Promise<Fonts | null> {
  fontsPromise ??= Promise.all(
    (Object.entries(FONT_FILES) as [keyof Fonts, string][]).map(async ([key, file]) => {
      const response = await fetch(`/fonts/${file}.ttf`);
      if (!response.ok) throw new Error(file);
      return [key, toBase64(await response.arrayBuffer())] as const;
    }),
  ).then((list) => Object.fromEntries(list) as Fonts).catch(() => {
    fontsPromise = null;
    return null;
  });
  return fontsPromise;
}

export interface CoverInfo {
  /** Linha pequena acima do título ("Relatório gerencial"). */
  kind: string;
  title: string;
  subtitle?: string | null;
  /** Dados do documento, em grade no pé da capa (os vazios ficam de fora). */
  meta: [string, string | null | undefined][];
  /** Até 4 números em destaque. */
  highlights?: { label: string; value: string; tone?: Tone }[];
  /** Logo da empresa (vai num cartão branco no alto). */
  logo?: { data: string; w: number; h: number } | null;
  /** Aviso no pé da capa ("Dado sensível: uso restrito"). */
  notice?: string | null;
}

export interface FooterInfo {
  /** Nome curto do documento, no cabeçalho de cada página. */
  title: string;
  company?: string | null;
  generatedBy?: string | null;
  notice?: string | null;
}

export interface Kpi { label: string; value: string; tone?: Tone; hint?: string }

export interface Pdf {
  doc: jsPDF;
  /** Família do texto (Inter ou, sem as fontes, Helvetica). */
  font: string;
  W: number;
  H: number;
  /** Largura útil (entre as margens). */
  width: number;
  cover(info: CoverInfo): void;
  /** Nova página de conteúdo; devolve onde o texto começa. */
  newPage(): number;
  /** Garante a altura na página (senão abre outra); devolve o y para continuar. */
  ensure(y: number, needed: number): number;
  /** Título de seção com o traço amarelo; devolve o y logo abaixo. */
  section(title: string, y: number, aside?: string): number;
  /** Cartões de números lado a lado; devolve o y logo abaixo. */
  kpis(items: Kpi[], y: number, height?: number): number;
  /** Tabela no tema do portal; devolve o y logo abaixo dela. */
  table(options: UserOptions): number;
  /** Pares "rótulo: valor" em duas colunas leves; devolve o y logo abaixo. */
  facts(rows: [string, string][], y: number, labelWidth?: number): number;
  /** Parágrafo com quebra de linha; devolve o y logo abaixo. */
  paragraph(text: string, y: number, options?: { size?: number; color?: Rgb; style?: 'normal' | 'italic' | 'bold'; width?: number; x?: number }): number;
  /** Barra de progresso (gráfico de barras horizontal). */
  bar(x: number, y: number, width: number, ratio: number, color?: Rgb, height?: number): void;
  /** Desenha cabeçalho e rodapé nas páginas (a capa fica de fora) e baixa o arquivo. */
  save(fileName: string, footer: FooterInfo): void;
}

/** Marca do CHECK-ON (prancheta com o visto), desenhada em vetor. */
export function drawMark(doc: jsPDF, x: number, y: number, size: number, background: Rgb = SIGNAL, foreground: Rgb = INK) {
  const s = size;
  doc.setFillColor(...background).roundedRect(x, y, s, s, s * 0.22, s * 0.22, 'F');
  doc.setDrawColor(...foreground).setLineWidth(s * 0.075);
  doc.setLineCap('round').setLineJoin('round');
  doc.roundedRect(x + s * 0.28, y + s * 0.24, s * 0.44, s * 0.56, s * 0.06, s * 0.06, 'S');
  doc.setFillColor(...foreground).roundedRect(x + s * 0.38, y + s * 0.16, s * 0.24, s * 0.14, s * 0.035, s * 0.035, 'F');
  doc.lines([[s * 0.085, s * 0.085], [s * 0.16, -s * 0.17]], x + s * 0.375, y + s * 0.53, [1, 1], 'S', false);
  doc.setLineCap('butt').setLineJoin('miter');
}

/** Abre o PDF com as fontes e o tema prontos. */
export async function createPdf(orientation: 'portrait' | 'landscape' = 'portrait'): Promise<Pdf & { autoTable: (typeof import('jspdf-autotable'))['default'] }> {
  const [{ jsPDF: JsPdf }, { default: autoTable }, fonts] = await Promise.all([import('jspdf'), import('jspdf-autotable'), loadFonts()]);
  const doc = new JsPdf({ unit: 'mm', format: 'a4', orientation });
  let font = 'helvetica';
  let heavy: [string, string] = ['helvetica', 'bold'];
  let semi: [string, string] = ['helvetica', 'bold'];
  if (fonts) {
    for (const [key, data] of Object.entries(fonts)) doc.addFileToVFS(`${FONT_FILES[key as keyof Fonts]}.ttf`, data);
    for (const style of ['normal', 'bold', 'italic', 'bolditalic'] as const) doc.addFont(`${FONT_FILES[style]}.ttf`, 'Inter', style);
    doc.addFont(`${FONT_FILES.heavy}.ttf`, 'InterHeavy', 'normal');
    doc.addFont(`${FONT_FILES.semi}.ttf`, 'InterSemi', 'normal');
    font = 'Inter';
    heavy = ['InterHeavy', 'normal'];
    semi = ['InterSemi', 'normal'];
  }
  doc.setFont(font, 'normal');
  doc.setLineHeightFactor(1.25);
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const width = W - MARGIN * 2;
  let hasCover = false;
  /** Maior tamanho (até max) em que o texto cabe na largura, com a fonte já escolhida. */
  const fitSize = (text: string, max: number, room: number) => {
    let size = max;
    while (size > 8 && (doc.getStringUnitWidth(text) * size) / doc.internal.scaleFactor > room) size -= 0.5;
    return size;
  };
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? CONTENT_TOP;

  const kit: Pdf = {
    doc,
    font,
    W,
    H,
    width,

    cover(info) {
      hasCover = true;
      const portrait = H > W;
      doc.setFillColor(...INK).rect(0, 0, W, H, 'F');
      // Desenho de fundo: anéis no canto, grade de pontos e a faixa amarela da marca.
      doc.setDrawColor(...NAVY_LINE).setLineWidth(0.35);
      for (let r = 24; r <= 170; r += 16) doc.circle(W - 8, 18, r, 'S');
      doc.setFillColor(...NAVY_LINE);
      for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) doc.circle(W - MARGIN - 2 - i * 5, H * (portrait ? 0.6 : 0.5) + j * 5, 0.45, 'F');
      doc.setFillColor(...NAVY).triangle(W, H - (portrait ? 92 : 70), W, H, W - (portrait ? 92 : 70), H, 'F');
      doc.setFillColor(...SIGNAL).rect(0, 0, 3.2, H, 'F');

      // Marca e empresa.
      drawMark(doc, MARGIN + 4, MARGIN + 2, 11);
      doc.setFont(...heavy).setFontSize(13).setTextColor(255, 255, 255).text('CHECK-ON', MARGIN + 19, MARGIN + 9.4, { charSpace: 0.5 });
      if (info.logo) {
        const box = { w: 46, h: 22 };
        const scale = Math.min((box.w - 6) / info.logo.w, (box.h - 6) / info.logo.h);
        const x = W - MARGIN - box.w;
        doc.setFillColor(255, 255, 255).roundedRect(x, MARGIN, box.w, box.h, 2.5, 2.5, 'F');
        try {
          doc.addImage(info.logo.data, x + (box.w - info.logo.w * scale) / 2, MARGIN + (box.h - info.logo.h * scale) / 2, info.logo.w * scale, info.logo.h * scale);
        } catch {
          // Imagem que o PDF não lê: a capa sai sem o logo.
        }
      }

      // Título.
      const textWidth = Math.min(width - 16, portrait ? 160 : 210);
      let y = portrait ? H * 0.33 : H * 0.3;
      doc.setFont(font, 'bold').setFontSize(9).setTextColor(...SIGNAL).text(info.kind.toUpperCase(), MARGIN + 4, y, { charSpace: 1.1 });
      y += 11;
      doc.setFont(...heavy).setFontSize(portrait ? 30 : 32).setTextColor(255, 255, 255);
      const titleLines = (doc.splitTextToSize(info.title, textWidth) as string[]).slice(0, 3);
      doc.text(titleLines, MARGIN + 4, y);
      y += titleLines.length * (portrait ? 12 : 12.8) - 4;
      doc.setFillColor(...SIGNAL).rect(MARGIN + 4, y, 22, 1.6, 'F');
      y += 9;
      if (info.subtitle) {
        doc.setFont(font, 'normal').setFontSize(12).setTextColor(...ON_DARK);
        const lines = (doc.splitTextToSize(info.subtitle, textWidth) as string[]).slice(0, 3);
        doc.text(lines, MARGIN + 4, y);
        y += lines.length * 6 + 4;
      }

      // Números em destaque.
      const highlights = (info.highlights ?? []).slice(0, 4);
      if (highlights.length) {
        y += 4;
        const gap = 4;
        const tile = Math.min(48, (textWidth - gap * (highlights.length - 1)) / highlights.length);
        highlights.forEach((h, i) => {
          const x = MARGIN + 4 + i * (tile + gap);
          doc.setFillColor(...NAVY).setDrawColor(...NAVY_LINE).setLineWidth(0.3).roundedRect(x, y, tile, 24, 2.5, 2.5, 'FD');
          doc.setFont(...heavy).setFontSize(fitSize(h.value, 17, tile - 8)).setTextColor(...TONE_ON_DARK[h.tone ?? 'neutral']).text(h.value, x + 4, y + 11.5);
          doc.setFont(font, 'normal').setFontSize(6.8).setTextColor(...ON_DARK_MUTED);
          doc.text((doc.splitTextToSize(h.label.toUpperCase(), tile - 8) as string[]).slice(0, 2), x + 4, y + 17.5);
        });
      }

      // Dados do documento no pé.
      const meta = info.meta.filter((m): m is [string, string] => !!m[1]);
      const columns = portrait ? 3 : 4;
      const rows = Math.ceil(meta.length / columns);
      const top = H - 22 - rows * 15;
      doc.setDrawColor(...NAVY_LINE).setLineWidth(0.3).line(MARGIN + 4, top - 6, W - MARGIN - (portrait ? 40 : 60), top - 6);
      const colWidth = (width - 8 - (portrait ? 30 : 50)) / columns;
      meta.forEach(([label, value], i) => {
        const x = MARGIN + 4 + (i % columns) * colWidth;
        const yy = top + Math.floor(i / columns) * 15;
        doc.setFont(font, 'bold').setFontSize(6.5).setTextColor(...ON_DARK_MUTED).text(label.toUpperCase(), x, yy, { charSpace: 0.6 });
        doc.setFont(...semi).setFontSize(9.5).setTextColor(255, 255, 255).text((doc.splitTextToSize(value, colWidth - 5) as string[]).slice(0, 2), x, yy + 5);
      });
      doc.setFont(font, 'normal').setFontSize(7).setTextColor(...ON_DARK_MUTED);
      doc.text(['Documento gerado pelo CHECK-ON', info.notice].filter(Boolean).join('  ·  '), MARGIN + 4, H - 10);
    },

    newPage() {
      doc.addPage();
      return CONTENT_TOP;
    },

    ensure(y, needed) {
      return y + needed > H - CONTENT_BOTTOM ? kit.newPage() : y;
    },

    section(title, y, aside) {
      y = kit.ensure(y, 26) + 5;
      doc.setFillColor(...SIGNAL).roundedRect(MARGIN, y - 4.2, 1.6, 5.4, 0.6, 0.6, 'F');
      doc.setFont(...semi).setFontSize(12).setTextColor(...INK).text(title, MARGIN + 4, y);
      if (aside) doc.setFont(font, 'normal').setFontSize(8.5).setTextColor(...MUTED).text(aside, W - MARGIN, y, { align: 'right' });
      return y + 4.5;
    },

    kpis(items, y, height = 19) {
      const gap = 4;
      const card = (width - gap * (items.length - 1)) / items.length;
      y = kit.ensure(y, height + 4);
      items.forEach((k, i) => {
        const x = MARGIN + i * (card + gap);
        const tone = TONE[k.tone ?? 'neutral'];
        doc.setFillColor(255, 255, 255).setDrawColor(...LINE).setLineWidth(0.25).roundedRect(x, y, card, height, 2, 2, 'FD');
        doc.setFillColor(...(k.tone && k.tone !== 'neutral' ? tone : NAVY)).rect(x, y + 3, 0.9, height - 6, 'F');
        doc.setFont(font, 'bold').setFontSize(6.6).setTextColor(...MUTED);
        doc.text((doc.splitTextToSize(k.label.toUpperCase(), card - 8) as string[])[0], x + 4, y + 6);
        doc.setFont(...heavy).setFontSize(fitSize(k.value, 15, card - 8)).setTextColor(...tone).text(k.value, x + 4, y + 13.5);
        if (k.hint) doc.setFont(font, 'normal').setFontSize(6.8).setTextColor(...MUTED).text((doc.splitTextToSize(k.hint, card - 8) as string[])[0], x + 4, y + height - 2.4);
      });
      return y + height + 6;
    },

    table(options) {
      const padding = { top: 2, bottom: 2, left: 2.4, right: 2.4 };
      autoTable(doc, {
        ...options,
        theme: 'plain',
        margin: { left: MARGIN, right: MARGIN, top: CONTENT_TOP + 2, bottom: CONTENT_BOTTOM, ...(options.margin as object | undefined) },
        styles: { font, fontSize: 8.4, textColor: TEXT, cellPadding: padding, lineColor: LINE, lineWidth: { bottom: 0.15 }, valign: 'middle', overflow: 'linebreak', ...options.styles },
        headStyles: { font, fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8, lineWidth: 0, cellPadding: { ...padding, top: 2.6, bottom: 2.6 }, ...options.headStyles },
        bodyStyles: { ...options.bodyStyles },
        footStyles: { font, fillColor: SOFT, textColor: TEXT, fontStyle: 'bold', ...options.footStyles },
        alternateRowStyles: { fillColor: ZEBRA, ...options.alternateRowStyles },
      });
      return lastY() + 6;
    },

    facts(rows, y, labelWidth = 46) {
      return kit.table({
        startY: y,
        body: rows,
        styles: { fontSize: 9, cellPadding: { top: 1.8, bottom: 1.8, left: 2.4, right: 2.4 } },
        alternateRowStyles: { fillColor: [255, 255, 255] },
        columnStyles: { 0: { cellWidth: labelWidth, fontStyle: 'bold', textColor: MUTED, fontSize: 8 } },
      });
    },

    paragraph(text, y, options = {}) {
      const size = options.size ?? 9;
      const lineHeight = size * 0.46;
      doc.setFont(font, options.style ?? 'normal').setFontSize(size).setTextColor(...(options.color ?? TEXT));
      const lines = doc.splitTextToSize(text, options.width ?? width) as string[];
      let at = y;
      for (const line of lines) {
        at = kit.ensure(at, lineHeight + 1);
        if (at === CONTENT_TOP) doc.setFont(font, options.style ?? 'normal').setFontSize(size).setTextColor(...(options.color ?? TEXT));
        doc.text(line, options.x ?? MARGIN, at + lineHeight * 0.8);
        at += lineHeight;
      }
      return at + 1.6;
    },

    bar(x, y, barWidth, ratio, color = CHART, height = 3.4) {
      doc.setFillColor(...CHART_TRACK).roundedRect(x, y, barWidth, height, height / 2, height / 2, 'F');
      const filled = Math.max(0, Math.min(1, ratio)) * barWidth;
      if (filled > 0) doc.setFillColor(...color).roundedRect(x, y, Math.max(height, filled), height, height / 2, height / 2, 'F');
    },

    save(fileName, footer) {
      const pages = doc.getNumberOfPages();
      const first = hasCover ? 2 : 1;
      const total = pages - first + 1;
      const stamp = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      const left = [`Gerado em ${stamp}${footer.generatedBy ? ` por ${footer.generatedBy}` : ''}`, footer.notice].filter(Boolean).join('  ·  ');
      for (let page = first; page <= pages; page++) {
        doc.setPage(page);
        drawMark(doc, MARGIN, 7.2, 5.2);
        doc.setFont(...heavy).setFontSize(7.6).setTextColor(...INK).text('CHECK-ON', MARGIN + 7, 11, { charSpace: 0.3 });
        const brandWidth = doc.getTextWidth('CHECK-ON') + 2.5;
        doc.setFont(font, 'normal').setFontSize(7.6).setTextColor(...MUTED);
        doc.text((doc.splitTextToSize(footer.title, W / 2) as string[])[0], MARGIN + 9 + brandWidth, 11);
        if (footer.company) doc.text(footer.company, W - MARGIN, 11, { align: 'right' });
        doc.setDrawColor(...LINE).setLineWidth(0.25).line(MARGIN, 15, W - MARGIN, 15);
        doc.setFillColor(...SIGNAL).rect(MARGIN, 14.6, 16, 0.8, 'F');
        doc.setDrawColor(...LINE).line(MARGIN, H - 11, W - MARGIN, H - 11);
        doc.setFont(font, 'normal').setFontSize(7).setTextColor(...MUTED);
        doc.text((doc.splitTextToSize(left, W - MARGIN * 2 - 30) as string[])[0], MARGIN, H - 6.5);
        doc.text(`${page - first + 1} / ${total}`, W - MARGIN, H - 6.5, { align: 'right' });
      }
      doc.save(fileName);
    },
  };
  return { ...kit, autoTable };
}

/** "28/12/2026 14:05". */
export function stampNow(): string {
  return new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
