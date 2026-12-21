// Planilha Excel (.xlsx) de verdade, gerada no navegador (a biblioteca só carrega quando a pessoa pede o arquivo).

export type XlsxValue = string | number | null | undefined;
export type XlsxSheet = { name: string; rows: XlsxValue[][] };

/** Baixa um .xlsx com uma aba por item; a primeira linha de cada aba vai em negrito (cabeçalho). */
export async function downloadXlsx(fileName: string, sheets: XlsxSheet[]): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = sheets.map((s) => ({
    sheet: s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31),
    stickyRowsCount: 1,
    data: s.rows.map((row, i) => row.map((v) => {
      if (v == null || v === '') return null;
      // Texto vai como texto (nunca como fórmula).
      const value = typeof v === 'number' ? v : String(v);
      return i === 0 ? { value, fontWeight: 'bold' as const } : { value };
    })),
  }));
  await writeXlsxFile(data).toFile(fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}
