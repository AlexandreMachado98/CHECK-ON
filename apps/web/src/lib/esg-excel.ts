// Planilha Excel (.xlsx) de verdade, gerada no navegador (a biblioteca só carrega quando a pessoa pede o arquivo).

import { downloadTable } from './excel-kit';

export type XlsxValue = string | number | null | undefined;
export type XlsxSheet = { name: string; rows: XlsxValue[][]; title?: string };

/** Baixa um .xlsx com uma aba por item, no visual do portal (título, cabeçalho fixo com filtro e linhas zebradas). */
export async function downloadXlsx(fileName: string, sheets: XlsxSheet[], subtitle?: string): Promise<void> {
  await downloadTable(fileName, sheets.map((s) => ({ name: s.name, title: s.title ?? s.name, rows: s.rows })), { subtitle });
}
