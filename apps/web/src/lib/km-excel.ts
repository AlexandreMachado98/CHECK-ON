import { format } from 'date-fns';
import type { CellObject, Feature, Row, Sheet, SheetData } from 'write-excel-file/browser';
import { countBy, groupRows, kmControl, kmPeriods, sumKm } from './km-control';
import type { RouteRow } from './routes';
import { frontTotals } from './routes-front';

export interface KmExcelContext {
  companyName?: string | null;
  generatedBy?: string | null;
  periodText: string;
  /** Filtros ativos da tela; vazio se não há. */
  filtersText?: string;
  /** O relatório passou do limite e só trouxe os primeiros trechos. */
  truncatedAt?: number | null;
}

const BRAND = '#059669';
const BRAND_DARK = '#047857';
const SOFT = '#ECFDF5';
const TEXT = '#0F172A';
const MUTED = '#64748B';
const LINE = '#E2E8F0';
const WARN = '#FEF3C7';
const WARN_TEXT = '#92400E';
const HEAT = ['#ECFDF5', '#D1FAE5', '#A7F3D0'];

type Style = Partial<Omit<CellObject, 'value' | 'type'>>;
type Value = string | number | Date | null | undefined;
/** Arquivos que a biblioteca aceita no navegador (ela não exporta este tipo). */
type FileContent = File | Blob | ArrayBuffer;
type KmSheet = Sheet<FileContent> & { data: SheetData; filterColumns?: number; headerRow?: number };

const TOTAL: Style = { fontWeight: 'bold', backgroundColor: SOFT, topBorderColor: BRAND, topBorderStyle: 'thin' };
const ALERT: Style = { fontWeight: 'bold', backgroundColor: WARN, textColor: WARN_TEXT };
const PERCENT: Style = { format: '0.0%' };
const BOLD: Style = { fontWeight: 'bold' };
const CENTER: Style = { align: 'center', indent: undefined };

/** Texto sempre vai como texto (nunca como fórmula); número e data vão como número e data, para somar e filtrar. */
function cell(value: Value, style: Style = {}): CellObject {
  const base: Style = { alignVertical: 'center', textColor: TEXT, bottomBorderColor: LINE, bottomBorderStyle: 'thin' };
  if (typeof value === 'number') return { ...base, align: 'right', format: '#,##0', ...style, value, type: Number } as CellObject;
  if (value instanceof Date) return { ...base, align: 'center', format: 'dd/mm/yyyy', ...style, value, type: Date } as CellObject;
  return { ...base, align: 'left', indent: 1, ...style, value: value || undefined, type: String } as CellObject;
}

const span = (value: string, columns: number, style: Style): Row =>
  [{ alignVertical: 'center', ...style, value, type: String, columnSpan: columns } as CellObject, ...Array<null>(columns - 1).fill(null)];

/** Cabeçalho da tabela; os nomes que começam com "#" são de colunas numéricas (à direita). */
const header = (names: string[]): Row => names.map((name) => ({
  value: name.replace(/^#/, ''), type: String, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND, alignVertical: 'center', wrap: true, height: 32,
  ...(name.startsWith('#') ? { align: 'right' } : { align: 'left', indent: 1 }),
}) as CellObject);

const widths = (list: number[]) => list.map((width) => ({ width }));
const time = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '');
const date = (day: string) => new Date(`${day}T00:00:00Z`);
const tripOf = (r: RouteRow) => r.tripId;
const driverOf = (r: RouteRow) => r.driver.id;
const lines = (text: string, width: number) => Math.max(1, Math.ceil(text.length / width));

/** Monta as abas da planilha completa de km. `shown`: trechos filtrados na tela; `all`: todos do período. */
export function kmSheets(shown: RouteRow[], all: RouteRow[], context: KmExcelContext, now = new Date()): KmSheet[] {
  const rows = [...shown].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const fronts = frontTotals(rows);
  const { vehicles, checks } = kmControl(rows, all);
  const totalKm = sumKm(rows);
  const filtered = !!context.filtersText;

  const title = (text: string, columns: number): SheetData => [
    span(text, columns, { fontSize: 16, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: BRAND_DARK, height: 32, indent: 1, align: 'left' }),
    span([context.companyName, `Período: ${context.periodText}`, context.filtersText].filter(Boolean).join('  ·  '), columns, { textColor: BRAND_DARK, backgroundColor: SOFT, height: 20, indent: 1, align: 'left' }),
    ...(context.truncatedAt ? [span(`Atenção: relatório incompleto. O período tem mais de ${context.truncatedAt.toLocaleString('pt-BR')} destinos e só os primeiros estão aqui. Baixe períodos menores.`, columns, { ...ALERT, height: 20, indent: 1, align: 'left' })] : []),
  ];
  const note = (text: string, columns: number) => span(text, columns, { fontSize: 9, textColor: MUTED, indent: 1, align: 'left' });
  const headerRow = context.truncatedAt ? 4 : 3;
  const table = { stickyRowsCount: headerRow, headerRow, orientation: 'landscape' as const };

  // ── Resumo ────────────────────────────────────────────────────────────────
  const cards: [string, number, boolean][] = [
    ['KM RODADOS', totalKm, false],
    ['VIAGENS', countBy(rows, tripOf), false],
    ['VEÍCULOS', vehicles.length, false],
    ['A CONFERIR', checks.length, checks.length > 0],
  ];
  const maxFront = Math.max(1, ...fronts.map((f) => f.km));
  const summary: KmSheet = {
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
  const byFront: KmSheet = {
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
  const byVehicle: KmSheet = {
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
  const byDay: KmSheet = {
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
  const records: KmSheet = {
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
  const review: KmSheet = {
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

const columnLetter = (count: number) => String.fromCharCode(64 + count);

/** O que a biblioteca não tem pronto: filtro no cabeçalho, folha A4 com a largura em uma página e cabeçalho repetido na impressão. */
function printAndFilter(sheets: KmSheet[]): Feature<FileContent> {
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

/** Baixa a planilha completa de km (.xlsx). A biblioteca só carrega quando a pessoa pede o arquivo. */
export async function downloadKmExcel(shown: RouteRow[], all: RouteRow[], context: KmExcelContext, now = new Date()): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sheets = kmSheets(shown, all, context, now);
  await writeXlsxFile(sheets, { features: [printAndFilter(sheets)], fontFamily: 'Calibri', fontSize: 10 })
    .toFile(`controle-de-km-${format(now, 'yyyy-MM-dd')}.xlsx`);
}
