import type { CellObject, Feature, Row, Sheet, SheetData } from 'write-excel-file/browser';
import { getStoredUser } from './session';

/** Visual e montagem das planilhas do portal (.xlsx), iguais em todos os relatórios. */
export interface ExcelContext {
  companyName?: string | null;
  generatedBy?: string | null;
  periodText: string;
  /** Filtros ativos da tela; vazio se não há. */
  filtersText?: string;
  /** O relatório passou do limite e veio cortado. */
  truncatedAt?: number | null;
}

/** Cores da marca (as mesmas do portal e dos PDFs): azul-marinho do trilho e o amarelo de sinalização. */
export const BRAND = '#1C2638';
export const BRAND_DARK = '#0B1220';
export const SIGNAL = '#F5B700';
export const SOFT = '#F1F5F9';
const TEXT = '#0F172A';
export const MUTED = '#64748B';
const LINE = '#E2E8F0';
export const ZEBRA = '#F8FAFC';
export const WARN = '#FEF3C7';
export const WARN_TEXT = '#92400E';
export const GOOD_TEXT = '#047857';
export const BAD_TEXT = '#BE123C';
export const HEAT = ['#EFF6FF', '#DBEAFE', '#BFDBFE'];
/** Fonte padrão do Office atual; versões antigas trocam por uma parecida. */
const FONT = 'Aptos';

export type Style = Partial<Omit<CellObject, 'value' | 'type'>>;
type Value = string | number | Date | null | undefined;
/** Arquivos que a biblioteca aceita no navegador (ela não exporta este tipo). */
type FileContent = File | Blob | ArrayBuffer;
export type ExcelSheet = Sheet<FileContent> & { data: SheetData; filterColumns?: number; headerRow?: number };

export const TOTAL: Style = { fontWeight: 'bold', backgroundColor: SOFT, topBorderColor: BRAND, topBorderStyle: 'thin' };
export const ALERT: Style = { fontWeight: 'bold', backgroundColor: WARN, textColor: WARN_TEXT };
export const PERCENT: Style = { format: '0.0%' };
export const BOLD: Style = { fontWeight: 'bold' };
export const CENTER: Style = { align: 'center', indent: undefined };

/** Texto sempre vai como texto (nunca como fórmula); número e data vão como número e data, para somar e filtrar. */
export function cell(value: Value, style: Style = {}): CellObject {
  const base: Style = { alignVertical: 'center', textColor: TEXT, bottomBorderColor: LINE, bottomBorderStyle: 'thin' };
  if (typeof value === 'number') return { ...base, align: 'right', format: '#,##0', ...style, value, type: Number } as CellObject;
  if (value instanceof Date) return { ...base, align: 'center', format: 'dd/mm/yyyy', ...style, value, type: Date } as CellObject;
  return { ...base, align: 'left', indent: 1, ...style, value: value || undefined, type: String } as CellObject;
}

export const span = (value: string, columns: number, style: Style): Row =>
  [{ alignVertical: 'center', ...style, value, type: String, columnSpan: columns } as CellObject, ...Array<null>(columns - 1).fill(null)];

/** Cabeçalho da tabela; os nomes que começam com "#" são de colunas numéricas (à direita). */
export const header = (names: string[]): Row => names.map((name) => ({
  value: name.replace(/^#/, ''), type: String, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND, alignVertical: 'center', wrap: true, height: 32,
  ...(name.startsWith('#') ? { align: 'right' } : { align: 'left', indent: 1 }),
}) as CellObject);

export const widths = (list: number[]) => list.map((width) => ({ width }));
export const date = (day: string) => new Date(`${day}T00:00:00Z`);
export const lines = (text: string, width: number) => Math.max(1, Math.ceil(text.length / width));


/** Faixa de título, rodapé e a linha em que fica o cabeçalho das tabelas. */
export function excelTitle(context: ExcelContext, what: string, kept = 'os primeiros') {
  const title = (text: string, columns: number): SheetData => [
    span(text, columns, { fontSize: 16, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND_DARK, height: 36, indent: 1, align: 'left', bottomBorderColor: SIGNAL, bottomBorderStyle: 'thick' }),
    span([context.companyName, context.periodText ? `Período: ${context.periodText}` : null, context.filtersText].filter(Boolean).join('  ·  '), columns, { textColor: BRAND, backgroundColor: SOFT, height: 22, indent: 1, align: 'left' }),
    ...(context.truncatedAt ? [span(`Atenção: relatório incompleto. O período tem mais de ${context.truncatedAt.toLocaleString('pt-BR')} ${what} e só ${kept} estão aqui. Baixe períodos menores.`, columns, { ...ALERT, height: 20, indent: 1, align: 'left' })] : []),
  ];
  const note = (text: string, columns: number) => span(text, columns, { fontSize: 9, textColor: MUTED, indent: 1, align: 'left' });
  return { title, note, headerRow: context.truncatedAt ? 4 : 3 };
}

const columnLetter = (count: number) => String.fromCharCode(64 + count);

/** O que a biblioteca não tem pronto: filtro no cabeçalho, folha A4 com a largura em uma página e cabeçalho repetido na impressão. */
function printAndFilter(sheets: ExcelSheet[]): Feature<FileContent> {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform: (xml, _options, { sheetIndex }) => {
            const { filterColumns, headerRow, data } = sheets[sheetIndex];
            let out = xml;
            if (filterColumns) out = out.replace('</sheetData>', `</sheetData><autoFilter ref="A${headerRow}:${columnLetter(filterColumns)}${data.length}"/>`);
            out = out.replace(/<sheetPr>.*?<\/sheetPr>|<sheetPr[^>]*\/>/, '').replace(/<worksheet[^>]*>/, (tag) => `${tag}<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`);
            return out.replace(/<pageSetup[^>]*>/, '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
          },
        },
        'xl/workbook.xml': {
          transform: (xml) => {
            const names = sheets
              .map((s, i) => (s.headerRow ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${s.sheet}'!$1:$${s.headerRow}</definedName>` : ''))
              .join('');
            return xml.replace(/<definedNames\/>|<definedNames><\/definedNames>/, () => `<definedNames>${names}</definedNames>`);
          },
        },
      },
    },
  };
}

/** Gera e baixa o arquivo. A biblioteca só carrega quando a pessoa pede. */
export async function downloadXlsx(sheets: ExcelSheet[], fileName: string): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(sheets, { features: [printAndFilter(sheets)], fontFamily: FONT, fontSize: 10 }).toFile(fileName);
}

// ─── Planilha simples de uma tabela (as exportações das telas) ──────────────────────────────

export type SheetValue = string | number | Date | null | undefined;

export interface TableSheet {
  /** Nome da aba (até 31 caracteres; símbolos que o Excel recusa viram espaço). */
  name: string;
  /** Título na faixa do topo (padrão: o nome da aba). */
  title?: string;
  /** Primeira linha = cabeçalho; o resto, os dados. */
  rows: SheetValue[][];
  /** Observação no pé da aba. */
  note?: string;
}

export interface TableOptions {
  /** Linha abaixo do título (filtros, período). */
  subtitle?: string | null;
  companyName?: string | null;
  generatedBy?: string | null;
}

const DATE_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
// Número no jeito brasileiro (1.234,5) ou simples; zero à esquerda (matrícula, código) fica texto.
const NUMBER_BR = /^-?(?:0|[1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d*)(?:,\d+)?$/;

/** Texto que é número ou data vira número ou data no Excel (para somar e filtrar); o resto fica texto. */
function typed(value: SheetValue): string | number | Date | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return value;
  const text = value.trim();
  const day = DATE_BR.exec(text);
  if (day) return new Date(Date.UTC(Number(day[3]), Number(day[2]) - 1, Number(day[1])));
  if (NUMBER_BR.test(text) && text.length <= 15) return Number(text.replace(/\./g, '').replace(',', '.'));
  // O apóstrofo contra fórmula do CSV não faz falta: na planilha o texto nunca vira fórmula.
  return /^'[=@+-]/.test(text) ? text.slice(1) : value;
}

/** Monta as abas: título, linha de contexto, cabeçalho fixo com filtro, linhas zebradas e larguras pelo conteúdo. */
export function tableSheets(sheets: TableSheet[], options: TableOptions = {}): ExcelSheet[] {
  const generated = `Gerado pelo CHECK-ON em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${options.generatedBy ? ` por ${options.generatedBy}` : ''}.`;
  return sheets.map((sheet) => {
    const [head = [], ...body] = sheet.rows;
    const columns = Math.max(1, head.length, ...body.map((r) => r.length));
    const values = body.map((row) => Array.from({ length: columns }, (_, i) => typed(row[i])));
    const numeric = Array.from({ length: columns }, (_, i) => values.length > 0 && values.every((r) => r[i] == null || typeof r[i] === 'number') && values.some((r) => typeof r[i] === 'number'));
    const width = Array.from({ length: columns }, (_, i) => {
      const longest = Math.max(String(head[i] ?? '').length, ...values.slice(0, 400).map((r) => (r[i] instanceof Date ? 10 : String(r[i] ?? '').split('\n').reduce((m, l) => Math.max(m, l.length), 0))));
      return Math.min(60, Math.max(9, Math.ceil(longest * 1.1) + 2));
    });
    const context = [options.companyName, options.subtitle].filter(Boolean).join('  ·  ');
    const data: SheetData = [
      span(sheet.title ?? sheet.name, columns, { fontSize: 16, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND_DARK, height: 36, indent: 1, align: 'left', bottomBorderColor: SIGNAL, bottomBorderStyle: 'thick' }),
      span(context || generated, columns, { textColor: BRAND, backgroundColor: SOFT, height: 22, indent: 1, align: 'left' }),
      header(head.map((h, i) => `${numeric[i] ? '#' : ''}${String(h ?? '')}`).concat(Array(columns - head.length).fill(''))),
      ...values.map((row, r): Row => row.map((v) => cell(v, {
        ...(r % 2 ? { backgroundColor: ZEBRA } : {}),
        ...(typeof v === 'string' && v.length > 60 ? { wrap: true } : {}),
        ...(typeof v === 'number' && !Number.isInteger(v) ? { format: '#,##0.0#' } : {}),
      }))),
      ...(values.length ? [] : [span('Nenhum registro.', columns, { textColor: MUTED, fontStyle: 'italic', indent: 1, align: 'left', height: 20 })]),
      [],
      ...(sheet.note ? [span(sheet.note, columns, { fontSize: 9, textColor: MUTED, indent: 1, align: 'left', wrap: true })] : []),
      ...(context ? [span(generated, columns, { fontSize: 9, textColor: MUTED, indent: 1, align: 'left' })] : []),
    ];
    return {
      sheet: sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31),
      data,
      columns: widths(width),
      stickyRowsCount: 3,
      headerRow: 3,
      showGridLines: false,
      orientation: columns > 6 ? 'landscape' : 'portrait',
      ...(values.length ? { filterColumns: columns } : {}),
    } as ExcelSheet;
  });
}

/** Baixa uma planilha .xlsx com o visual do portal; empresa e quem gerou vêm da sessão. */
export async function downloadTable(fileName: string, sheets: TableSheet[], options: TableOptions = {}): Promise<void> {
  const user = getStoredUser();
  const name = fileName.replace(/\.(csv|xlsx)$/i, '') + '.xlsx';
  await downloadXlsx(tableSheets(sheets, { companyName: user?.tenantName, generatedBy: user?.name, ...options }), name);
}

/** Tabela única da tela (primeira linha = cabeçalho) numa planilha .xlsx com o visual do portal. */
export function downloadSheet(title: string, fileName: string, rows: SheetValue[][], options: TableOptions & { sheetName?: string; note?: string } = {}): Promise<void> {
  return downloadTable(fileName, [{ name: options.sheetName ?? title, title, rows, note: options.note }], options);
}
