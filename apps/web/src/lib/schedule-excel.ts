import type { CellObject, Row, SheetData as XlsxData } from 'write-excel-file/browser';
import { colorOf, customCodeDays, hoursOf, shiftCodes, type SheetData } from '@/app/dashboard/escala/sheet';
import { KIND_LABEL, customColor, isCustomCode, shownCode } from './schedule-legend';
import { BAD_TEXT, BOLD, CENTER, TOTAL, WARN, WARN_TEXT, cell, downloadXlsx, excelTitle, header, widths, type ExcelSheet } from './excel-kit';

const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Um dia da grade: a sigla que aparece, as cores e o que ela quer dizer (as mesmas regras da tela). */
export function scheduleDayCell(data: SheetData, codes: Map<string, string>, row: SheetData['rows'][number], day: string) {
  const c = row.days[day];
  const mark = c ? undefined : row.marks?.[day];
  const custom = mark?.code ?? c?.code ?? null;
  const code = custom ?? (c ? (c.start && c.end ? codes.get(`${c.start}-${c.end}`) ?? 'T' : 'T') : 'F');
  const item = custom ? (data.legend ?? []).find((i) => i.code === custom) : undefined;
  const color = custom ? customColor(item) : colorOf(code);
  return { shown: shownCode(data.legend, code), code, color, work: !!c, absence: !!mark, risk: !!c?.risk };
}

/**
 * Escala do mês em planilha (.xlsx): um colaborador por linha e um dia por coluna, com as siglas e cores da grade
 * (as siglas trocadas na legenda, como FG no lugar de F), dias trabalhados, ausências e horas (HHT); uma aba com a
 * legenda e outra com o detalhe de cada dia (horário, veículo, frente, observação).
 */
export async function downloadScheduleXlsx(data: SheetData, company: string | null | undefined) {
  const { days } = data;
  const codes = shiftCodes(data.rows, days);
  const dailyOf = (code?: string | null) => (data.scales ?? []).find((x) => x.code === code)?.daily ?? 0;
  const limit = data.monthLimit ?? null;
  const monthName = new Date(`${data.month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const rows = data.rows
    .filter((r) => days.some((d) => r.days[d]) || Object.keys(r.marks ?? {}).length > 0)
    .sort((a, b) => a.driver.name.localeCompare(b.driver.name, 'pt-BR'));
  const context = { companyName: company, periodText: monthName };
  const { title, note } = excelTitle(context, 'colaboradores');

  // ─── Aba "Escala": a grade do mês ────────────────────────────────
  const fixed = ['Colaborador', 'Matrícula', 'Escala'];
  const columns = fixed.length + days.length + 3;
  const dayHead = (d: string): CellObject => ({
    value: `${WEEKDAYS[weekday(d)]}\n${Number(d.slice(8))}`, type: String, fontWeight: 'bold', textColor: '#FFFFFF', wrap: true, height: 32,
    backgroundColor: weekday(d) === 0 || weekday(d) === 6 ? '#C0262D' : '#16346B', align: 'center', alignVertical: 'center',
  } as CellObject);
  const grid: XlsxData = [
    ...title(`Escala de trabalho — ${monthName}`, columns),
    [...header(fixed), ...days.map(dayHead), ...header(['#Dias trab.', '#Ausências', '#HHT'])],
  ];
  let totalHours = 0;
  for (const r of rows) {
    const cells = days.map((d) => scheduleDayCell(data, codes, r, d));
    const worked = days.filter((d) => r.days[d]);
    const hours = round1(worked.reduce((s, d) => { const c = r.days[d]; return s + (c.start && c.end ? hoursOf(c) : dailyOf(r.driver.workScale)); }, 0));
    totalHours += hours;
    const over = limit != null && hours > limit;
    grid.push([
      cell(r.driver.name, BOLD),
      cell(r.driver.matricula),
      cell(r.driver.isRelief ? 'FOLGUISTA' : r.driver.workScale ?? '—', CENTER),
      ...cells.map((c) => cell(c.shown, {
        ...CENTER, fontWeight: 'bold', backgroundColor: c.color.bg, textColor: c.color.fg,
        ...(c.risk ? { topBorderColor: BAD_TEXT, topBorderStyle: 'thick', bottomBorderColor: BAD_TEXT, bottomBorderStyle: 'thick', leftBorderColor: BAD_TEXT, leftBorderStyle: 'thick', rightBorderColor: BAD_TEXT, rightBorderStyle: 'thick' } : {}),
      })),
      cell(worked.length),
      cell(cells.filter((c) => c.absence).length),
      cell(hours, { format: '#,##0.0', ...(over ? { backgroundColor: WARN, textColor: WARN_TEXT, fontWeight: 'bold' } : {}) }),
    ] as Row);
  }
  if (!rows.length) grid.push([cell('Ninguém com escala neste mês.', { fontStyle: 'italic', columnSpan: columns } as never), ...Array<null>(columns - 1).fill(null)]);
  else grid.push([cell(`Total: ${rows.length} ${rows.length === 1 ? 'colaborador' : 'colaboradores'}`, { ...TOTAL, columnSpan: fixed.length + days.length } as never), ...Array<null>(fixed.length + days.length - 1).fill(null), cell(rows.reduce((s, r) => s + days.filter((d) => r.days[d]).length, 0), TOTAL), cell(null, TOTAL), cell(round1(totalHours), { ...TOTAL, format: '#,##0.0' })] as Row);
  grid.push([], note(`HHT: horas do turno sem o intervalo${limit != null ? `; em amarelo, acima do limite legal do mês (${round1(limit)} h)` : ''}. Borda vermelha: dia gravado fora da lei com risco assumido.`, columns));

  // ─── Aba "Legenda": o que cada sigla quer dizer ────────────────────────────────
  const legendMap = new Map((data.legend ?? []).map((i) => [i.code, i.label]));
  const codeDays = customCodeDays(rows, days);
  const legend: XlsxData = [...title(`Legenda — ${monthName}`, 4), header(['Sigla', 'Quer dizer', 'Tipo', '#Dias no mês'])];
  const badge = (code: string, color: { bg: string; fg: string }) => cell(code, { ...CENTER, fontWeight: 'bold', backgroundColor: color.bg, textColor: color.fg });
  legend.push([badge(shownCode(data.legend, 'F'), colorOf('F')), cell(legendMap.get('F') ?? 'Folga'), cell('Folga'), cell(null)]);
  for (const [key, code] of codes) {
    const [start, end] = key.split('-');
    legend.push([badge(shownCode(data.legend, code), colorOf(code)), cell([legendMap.get(code), `${start} às ${end}`].filter(Boolean).join(' · ')), cell('Turno'), cell(null)]);
  }
  if (!codes.size) legend.push([badge(shownCode(data.legend, 'T'), colorOf('T')), cell(legendMap.get('T') ?? 'Trabalho'), cell('Turno'), cell(null)]);
  for (const i of (data.legend ?? []).filter((x) => isCustomCode(x.code))) legend.push([badge(i.code, customColor(i)), cell(i.label), cell(i.kind ? KIND_LABEL[i.kind] : null), codeDays.get(i.code) ? cell(codeDays.get(i.code)) : cell(null)]);

  // ─── Aba "Dias": o detalhe de cada dia (para filtrar) ────────────────────────────────
  const detailHead = ['Data', 'Dia', 'Colaborador', 'Sigla', 'Quer dizer', 'Início', 'Fim', '#Horas', 'Veículo', 'Frente / destino', 'Observação'];
  const detail: XlsxData = [...title(`Dias da escala — ${monthName}`, detailHead.length), header(detailHead)];
  for (const d of days) for (const r of rows) {
    const c = r.days[d];
    const mark = c ? undefined : r.marks?.[d];
    if (!c && !mark) continue;
    const day = scheduleDayCell(data, codes, r, d);
    const meaning = legendMap.get(day.code) ?? (mark ? mark.code : c?.code ? c.code : 'Trabalho');
    detail.push([
      cell(new Date(`${d}T00:00:00Z`)),
      cell(WEEKDAYS[weekday(d)], CENTER),
      cell(r.driver.name),
      cell(day.shown, { ...CENTER, fontWeight: 'bold', backgroundColor: day.color.bg, textColor: day.color.fg }),
      cell(meaning),
      cell(c?.start, CENTER),
      cell(c?.end, CENTER),
      c ? cell(round1(c.start && c.end ? hoursOf(c) : dailyOf(r.driver.workScale)), { format: '#,##0.0' }) : cell(null),
      cell(c?.vehicle),
      cell(c ? c.front ?? c.destination : null),
      cell([c?.notes ?? mark?.notes, c?.risk ? `Fora da lei com risco assumido: ${c.risk}` : null, mark?.by ? `marcado por ${mark.by}` : null].filter(Boolean).join(' · ')),
    ] as Row);
  }

  const sheets: ExcelSheet[] = [
    { sheet: 'Escala', data: grid, orientation: 'landscape', showGridLines: false, stickyRowsCount: 3, stickyColumnsCount: 1, headerRow: 3, columns: widths([30, 12, 11, ...days.map(() => 5.5), 9, 10, 8]) },
    { sheet: 'Legenda', data: legend, showGridLines: false, headerRow: 3, columns: widths([10, 46, 12, 12]) },
    { sheet: 'Dias', data: detail, orientation: 'landscape', showGridLines: false, stickyRowsCount: 3, headerRow: 3, filterColumns: detailHead.length, columns: widths([11, 6, 30, 8, 24, 8, 8, 8, 16, 24, 44]) },
  ];
  await downloadXlsx(sheets, `escala-${data.month}.xlsx`);
}
