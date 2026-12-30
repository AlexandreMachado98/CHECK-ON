import type { CellObject, Feature, Row, Sheet, SheetData } from 'write-excel-file/browser';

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

export const BRAND = '#059669';
export const BRAND_DARK = '#047857';
export const SOFT = '#ECFDF5';
const TEXT = '#0F172A';
export const MUTED = '#64748B';
const LINE = '#E2E8F0';
export const WARN = '#FEF3C7';
export const WARN_TEXT = '#92400E';
export const HEAT = ['#ECFDF5', '#D1FAE5', '#A7F3D0'];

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
    span(text, columns, { fontSize: 16, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND_DARK, height: 32, indent: 1, align: 'left' }),
    span([context.companyName, `Período: ${context.periodText}`, context.filtersText].filter(Boolean).join('  ·  '), columns, { textColor: BRAND_DARK, backgroundColor: SOFT, height: 20, indent: 1, align: 'left' }),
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
  await writeXlsxFile(sheets, { features: [printAndFilter(sheets)], fontFamily: 'Calibri', fontSize: 10 }).toFile(fileName);
}
