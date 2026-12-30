import { format } from 'date-fns';
import type { CellObject, Row, SheetData } from 'write-excel-file/browser';
import { ALERT, BOLD, BRAND, BRAND_DARK, CENTER, HEAT, MUTED, PERCENT, SOFT, TOTAL, WARN, WARN_TEXT, cell, date, downloadXlsx, excelTitle, header, lines, span, widths, type ExcelContext, type ExcelSheet } from './excel-kit';
import { countBy, groupRows, kmControl, kmPeriods, sumKm } from './km-control';
import type { RouteRow } from './routes';
import { frontTotals } from './routes-front';

export type KmExcelContext = ExcelContext;

const time = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '');
const tripOf = (r: RouteRow) => r.tripId;
const driverOf = (r: RouteRow) => r.driver.id;
/** Monta as abas da planilha completa de km. `shown`: trechos filtrados na tela; `all`: todos do período. */
export function kmSheets(shown: RouteRow[], all: RouteRow[], context: KmExcelContext, now = new Date()): ExcelSheet[] {
  const rows = [...shown].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const fronts = frontTotals(rows);
  const { vehicles, checks } = kmControl(rows, all);
  const totalKm = sumKm(rows);
  const filtered = !!context.filtersText;
  const { title, note, headerRow } = excelTitle(context, 'destinos');
  const table = { stickyRowsCount: headerRow, headerRow, orientation: 'landscape' as const };

  // ── Resumo ────────────────────────────────────────────────────────────────
  const cards: [string, number, boolean][] = [
    ['KM RODADOS', totalKm, false],
    ['VIAGENS', countBy(rows, tripOf), false],
    ['VEÍCULOS', vehicles.length, false],
    ['A CONFERIR', checks.length, checks.length > 0],
  ];
  const maxFront = Math.max(1, ...fronts.map((f) => f.km));
  const summary: ExcelSheet = {
    sheet: 'Resumo', orientation: 'landscape', showGridLines: false, columns: widths([30, 24, 13, 12, 12, 12, 13, 28]),
    data: [
      ...title('Controle de km', 8),
      [],
      cards.flatMap(([label, , warn]) => span(label, 2, { fontSize: 9, align: 'center', textColor: MUTED, backgroundColor: warn ? WARN : SOFT, height: 20 })),
      cards.flatMap(([, value, warn]): Row => [{ value, type: Number, format: '#,##0', columnSpan: 2, fontSize: 20, fontWeight: 'bold', align: 'center', alignVertical: 'center', height: 34, textColor: warn ? WARN_TEXT : BRAND_DARK, backgroundColor: warn ? WARN : SOFT } as CellObject, null]),
      [],
      header(['Frente de trabalho', 'Contrato', '#Km rodados', '#% do total', '#Viagens', '#Veículos', '#Motoristas', 'Comparativo']),
      ...fronts.map((f): Row => [
        cell(f.name, BOLD), cell(f.contract), cell(f.km), cell(totalKm ? f.km / totalKm : 0, PERCENT), cell(f.trips), cell(f.vehicles.length), cell(f.drivers),
        cell(f.km ? '█'.repeat(Math.max(1, Math.round((f.km / maxFront) * 15))) : '', { textColor: BRAND }),
      ]),
      [cell('Total', TOTAL), cell('', TOTAL), cell(totalKm, TOTAL), cell(totalKm ? 1 : 0, { ...TOTAL, ...PERCENT }), cell(countBy(rows, tripOf), TOTAL), cell(vehicles.length, TOTAL), cell(countBy(rows, driverOf), TOTAL), cell('', TOTAL)],
      note('Um veículo ou motorista pode rodar em mais de uma frente; no total ele conta uma vez.', 8),
      note(`Gerado pelo CHECK-ON em ${format(now, 'dd/MM/yyyy HH:mm')}${context.generatedBy ? ` por ${context.generatedBy}` : ''}.`, 8),
    ],
  };

  // ── Por frente ────────────────────────────────────────────────────────────
  const byFront: ExcelSheet = {
    sheet: 'Por frente', ...table, columns: widths([30, 24, 12, 12, 12, 12, 11, 10, 12, 36]),
    data: [
      ...title('Km por frente de trabalho e veículo', 10),
      header(['Frente de trabalho', 'Contrato', 'Placa', 'Prefixo', '#Km rodados', '#% da frente', '#Viagens', '#Dias', '#Média km/dia', 'Motoristas']),
      ...fronts.flatMap((f): SheetData => [
        ...f.vehicles.map((v): Row => {
          const drivers = [...new Set(v.legs.map((r) => r.driver.name))].join(', ');
          return [
            cell(f.name), cell(v.legs[0].contract), cell(v.plate, BOLD), cell(v.prefix), cell(v.km), cell(f.km ? v.km / f.km : 0, PERCENT), cell(v.trips), cell(v.days),
            cell(Math.round(v.km / v.days)), cell(drivers, { wrap: true, height: 16 * lines(drivers, 36) }),
          ];
        }),
        [cell(`Total ${f.name}`, TOTAL), cell('', TOTAL), cell('', TOTAL), cell('', TOTAL), cell(f.km, TOTAL), cell(f.km ? 1 : 0, { ...TOTAL, ...PERCENT }), cell(f.trips, TOTAL), cell(f.days, TOTAL), cell('', TOTAL), cell('', TOTAL)],
      ]),
    ],
  };

  // ── Por veículo ───────────────────────────────────────────────────────────
  const vehicleColumns = filtered ? 11 : 10;
  const total = (pick: (v: (typeof vehicles)[number]) => number) => vehicles.reduce((sum, v) => sum + pick(v), 0);
  const byVehicle: ExcelSheet = {
    sheet: 'Por veículo', ...table, columns: widths([12, 12, 13, 13, 13, 12, 13, ...(filtered ? [13] : []), 10, 10, 50]),
    data: [
      ...title('Controle de km por veículo', vehicleColumns),
      header(['Placa', 'Prefixo', '#Hodômetro inicial', '#Hodômetro final', '#Km no hodômetro', '#Km em rota', '#Km sem registro', ...(filtered ? ['#Km nos filtros'] : []), '#Viagens', '#Dias', 'Frentes em que rodou']),
      ...vehicles.map((v): Row => [
        cell(v.plate, BOLD), cell(v.prefix), cell(v.firstKm), cell(v.lastKm), cell(v.lastKm - v.firstKm), cell(v.routeKm, BOLD), cell(v.missingKm, v.missingKm ? ALERT : {}),
        ...(filtered ? [cell(v.filteredKm, BOLD)] : []),
        cell(v.trips), cell(v.days), cell(v.fronts.map((f) => `${f.name} (${f.km.toLocaleString('pt-BR')} km)`).join('\n'), { wrap: true, height: 16 * v.fronts.length }),
      ]),
      [cell('Total', TOTAL), cell('', TOTAL), cell('', TOTAL), cell('', TOTAL), cell(total((v) => v.lastKm - v.firstKm), TOTAL), cell(total((v) => v.routeKm), TOTAL), cell(total((v) => v.missingKm), TOTAL),
        ...(filtered ? [cell(total((v) => v.filteredKm), TOTAL)] : []), cell('', TOTAL), cell('', TOTAL), cell('', TOTAL)],
      note('Km sem registro: o hodômetro andou entre um registro e a saída seguinte sem rota lançada no aplicativo.', vehicleColumns),
      ...(filtered ? [note('Esta aba usa todas as rotas de cada veículo no período; só "Km nos filtros" segue os filtros da tela.', vehicleColumns)] : []),
    ],
  };

  // ── Km por dia (ou por mês) ───────────────────────────────────────────────
  const { unit, columns, keyOf } = kmPeriods(rows);
  const daily = [...groupRows(rows, (r) => r.vehicle.id).values()]
    .map((list) => ({ vehicle: list[0].vehicle, km: sumKm(list), per: new Map([...groupRows(list, (r) => keyOf(r.day))].map(([key, l]) => [key, sumKm(l)])) }))
    .sort((a, b) => b.km - a.km || a.vehicle.plate.localeCompare(b.vehicle.plate));
  const maxCell = Math.max(1, ...daily.flatMap((d) => [...d.per.values()]));
  const perColumn = new Map([...groupRows(rows, (r) => keyOf(r.day))].map(([key, l]) => [key, sumKm(l)]));
  const byDay: ExcelSheet = {
    sheet: `Km por ${unit}`, ...table, stickyColumnsCount: 2, columns: widths([12, 12, ...columns.map(() => (unit === 'dia' ? 8 : 10)), 12]),
    data: [
      // Em períodos curtos a tabela é estreita: o título ocupa mais colunas para não cortar o texto.
      ...title(`Km por veículo em cada ${unit}`, Math.max(12, columns.length + 3)),
      header(['Placa', 'Prefixo', ...columns.map((c) => `#${c.label}`), '#Total']),
      ...daily.map((d): Row => [
        cell(d.vehicle.plate, BOLD), cell(d.vehicle.prefix),
        ...columns.map((c) => {
          const value = d.per.get(c.key) ?? 0;
          return value ? cell(value, { backgroundColor: HEAT[Math.min(2, Math.floor((value / maxCell) * 3))] }) : cell('–', { align: 'right', indent: undefined, textColor: MUTED });
        }),
        cell(d.km, BOLD),
      ]),
      [cell('Total', TOTAL), cell('', TOTAL), ...columns.map((c) => cell(perColumn.get(c.key) ?? 0, TOTAL)), cell(totalKm, TOTAL)],
    ],
  };

  // ── Registros ─────────────────────────────────────────────────────────────
  const records: ExcelSheet = {
    sheet: 'Registros', ...table, filterColumns: 14, columns: widths([12, 9, 10, 27, 22, 11, 11, 28, 11, 32, 12, 12, 11, 15]),
    data: [
      ...title('Registros de km', 14),
      header(['Data', 'Saída', 'Chegada', 'Frente de trabalho', 'Contrato', 'Placa', 'Prefixo', 'Motorista', 'Matrícula', 'Destino', '#Km inicial', '#Km final', '#Km rodado', 'Situação']),
      ...rows.map((r): Row => [
        cell(date(r.day)), cell(time(r.startedAt), CENTER), cell(time(r.endedAt), CENTER), cell(r.workFront?.name ?? 'Sem frente de trabalho'), cell(r.contract), cell(r.vehicle.plate, BOLD), cell(r.vehicle.prefix),
        cell(r.driver.name), cell(r.driver.matricula), cell(`${r.kind === 'IDA' ? 'Ida' : 'Volta'}: ${r.routeLabel}`), cell(r.startKm), cell(r.endKm), cell(r.kmDriven, BOLD),
        cell(r.status === 'DONE' ? 'Concluído' : 'Em andamento', r.status === 'DONE' ? {} : ALERT),
      ]),
    ],
  };

  // ── A conferir ────────────────────────────────────────────────────────────
  const review: ExcelSheet = {
    sheet: 'A conferir', ...table, ...(checks.length ? { filterColumns: 7 } : {}), columns: widths([24, 12, 11, 11, 28, 27, 66]),
    data: [
      ...title('Registros a conferir', 7),
      header(['Motivo', 'Data', 'Placa', 'Prefixo', 'Motorista', 'Frente de trabalho', 'Detalhe']),
      ...(checks.length
        ? checks.map(({ reason, row, detail }): Row => [
            cell(reason, ALERT), cell(date(row.day)), cell(row.vehicle.plate), cell(row.vehicle.prefix), cell(row.driver.name), cell(row.workFront?.name ?? 'Sem frente de trabalho'),
            cell(detail, { wrap: true, height: 16 * lines(detail, 66) }),
          ])
        : [span('Nada a conferir neste período.', 7, { textColor: BRAND_DARK, indent: 1, align: 'left' })]),
    ],
  };

  return [summary, byFront, byVehicle, byDay, records, review];
}

/** Baixa a planilha completa de km (.xlsx). */
export async function downloadKmExcel(shown: RouteRow[], all: RouteRow[], context: KmExcelContext, now = new Date()): Promise<void> {
  await downloadXlsx(kmSheets(shown, all, context, now), `controle-de-km-${format(now, 'yyyy-MM-dd')}.xlsx`);
}
