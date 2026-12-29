import { format } from 'date-fns';
import type { CellObject, Row } from 'write-excel-file/browser';
import { CALIBRATION_LABEL, DECISION_LABEL, REASON_LABEL, STATUS_LABEL, byDriver, calibrationState, count, departureText, needsDecision, resultText, type BreathDeparture, type BreathDevice, type BreathTest } from './breath';
import { localIsoToday } from './electromechanical';
import { ALERT, BOLD, BRAND_DARK, CENTER, MUTED, PERCENT, SOFT, TOTAL, WARN, WARN_TEXT, cell, date, downloadXlsx, excelTitle, header, lines, span, widths, type ExcelContext, type ExcelSheet, type Style } from './excel-kit';

const RESULT: Style = { format: '0.00' };
const time = (iso: string | null) => (iso ? format(new Date(iso), 'HH:mm') : '');
const stamp = (iso: string | null) => (iso ? format(new Date(iso), 'dd/MM/yyyy HH:mm') : '');

/** Abas da planilha do bafômetro: Resumo, Por motorista, Registros, Pendências e Aparelhos. */
export function breathSheets(tests: BreathTest[], departures: BreathDeparture[], devices: BreathDevice[], context: ExcelContext, now = new Date()): ExcelSheet[] {
  const rows = [...tests].sort((a, b) => a.testedAt.localeCompare(b.testedAt));
  const drivers = byDriver(rows, departures);
  const { title, note, headerRow } = excelTitle(context, 'registros', 'os mais recentes');
  const table = { stickyRowsCount: headerRow, headerRow, orientation: 'landscape' as const };
  const pending = rows.filter(needsDecision);

  const cards: [string, number, boolean][] = [
    ['REGISTROS', rows.length, false],
    ['APROVADOS', count(rows, 'APROVADO'), false],
    ['ACIMA DO LIMITE', count(rows, 'ACIMA'), count(rows, 'ACIMA') > 0],
    ['PENDÊNCIAS', pending.length + departures.length, pending.length + departures.length > 0],
  ];
  const contracts = [...new Set(rows.flatMap((t) => (t.contracts.length ? t.contracts : ['Sem contrato'])))].sort((a, b) => a.localeCompare(b));
  const line = (name: string, list: BreathTest[], style: Style): Row => [
    cell(name, { ...BOLD, ...style }), cell(list.length, style), cell(count(list, 'APROVADO'), style), cell(count(list, 'ACIMA'), count(list, 'ACIMA') && !style.fontWeight ? ALERT : style),
    cell(count(list, 'NAO_REALIZADO'), style), cell(list.length ? count(list, 'APROVADO') / list.length : 0, { ...style, ...PERCENT }), cell(new Set(list.map((t) => t.driver.id)).size, style), cell(list.filter(needsDecision).length, style),
  ];
  const summary: ExcelSheet = {
    sheet: 'Resumo', orientation: 'landscape', showGridLines: false, columns: widths([34, 13, 13, 15, 15, 14, 13, 18]),
    data: [
      ...title('Controle de bafômetro', 8),
      [],
      cards.flatMap(([label, , warn]) => span(label, 2, { fontSize: 9, align: 'center', textColor: MUTED, backgroundColor: warn ? WARN : SOFT, height: 20 })),
      cards.flatMap(([, value, warn]): Row => [{ value, type: Number, format: '#,##0', columnSpan: 2, fontSize: 20, fontWeight: 'bold', align: 'center', alignVertical: 'center', height: 34, textColor: warn ? WARN_TEXT : BRAND_DARK, backgroundColor: warn ? WARN : SOFT } as CellObject, null]),
      [],
      header(['Contrato', '#Registros', '#Aprovados', '#Acima do limite', '#Não realizados', '#% aprovado', '#Motoristas', '#Esperam decisão']),
      ...contracts.map((name) => line(name, rows.filter((t) => (t.contracts.length ? t.contracts.includes(name) : name === 'Sem contrato')), {})),
      line('Total', rows, TOTAL),
      note('Motorista de mais de um contrato aparece em cada um deles; no total conta uma vez.', 8),
      note(`Dado sensível de saúde: compartilhe só com quem precisa. Gerado pelo CHECK-ON em ${format(now, 'dd/MM/yyyy HH:mm')}${context.generatedBy ? ` por ${context.generatedBy}` : ''}.`, 8),
    ],
  };

  const people: ExcelSheet = {
    sheet: 'Por motorista', ...table, ...(drivers.length ? { filterColumns: 11 } : {}), columns: widths([32, 14, 26, 11, 11, 12, 15, 12, 14, 18, 18]),
    data: [
      ...title('Bafômetro por motorista', 11),
      header(['Motorista', 'Matrícula', 'Contrato', '#Registros', '#Aprovados', '#Acima do limite', '#Não realizados', '#Maior resultado', '#Esperam decisão', '#Saídas sem teste ou liberação', 'Último registro']),
      ...drivers.map((d): Row => [
        cell(d.driver.name, BOLD), cell(d.driver.matricula), cell(d.contracts), cell(d.total), cell(d.approved), cell(d.over, d.over ? ALERT : {}), cell(d.missed, d.missed ? ALERT : {}),
        cell(d.max, d.max != null ? RESULT : {}), cell(d.pending, d.pending ? ALERT : {}), cell(d.departures, d.departures ? ALERT : {}), cell(stamp(d.last), CENTER),
      ]),
    ],
  };

  const records: ExcelSheet = {
    sheet: 'Registros', ...table, ...(rows.length ? { filterColumns: 15 } : {}), columns: widths([12, 8, 30, 12, 24, 16, 12, 11, 30, 14, 34, 13, 22, 36, 40]),
    data: [
      ...title('Registros de bafômetro', 15),
      header(['Data', 'Hora', 'Motorista', 'Matrícula', 'Contrato', 'Situação', '#Resultado (mg/L)', '#Limite (mg/L)', 'Aparelho', 'Nº do teste', 'Motivo / observação', 'Decisão', 'Decidido por', 'Justificativa', 'Correção']),
      ...rows.map((t): Row => {
        const reason = [t.reason ? REASON_LABEL[t.reason] : '', t.note, t.calibrationExpired ? 'Calibração do aparelho vencida' : ''].filter(Boolean).join('. ');
        const edit = t.originalResult != null ? `Era ${t.originalResult.toLocaleString('pt-BR')} mg/L; corrigido por ${t.editedByName} em ${stamp(t.editedAt)}: ${t.editNote}` : '';
        const height = 16 * Math.max(lines(reason, 34), lines(t.decisionNote ?? '', 36), lines(edit, 40));
        return [
          cell(date(t.day)), cell(time(t.testedAt), CENTER), cell(t.driver.name, BOLD), cell(t.driver.matricula), cell(t.contracts.join(', ')), cell(STATUS_LABEL[t.status], t.status === 'APROVADO' ? {} : ALERT),
          cell(t.resultMgL, t.resultMgL != null ? RESULT : {}), cell(t.limitMgL, RESULT), cell(t.device?.label), cell(t.testNumber), cell(reason, { wrap: true, height }),
          cell(t.decision ? DECISION_LABEL[t.decision] : needsDecision(t) ? 'Pendente' : '', needsDecision(t) ? ALERT : {}), cell(t.decidedByName), cell(t.decisionNote, { wrap: true }), cell(edit, { wrap: true }),
        ];
      }),
    ],
  };

  const items = [
    ...pending.map((t) => ({ at: t.testedAt, day: t.day, driver: t.driver, what: 'Espera decisão do gestor', detail: `${STATUS_LABEL[t.status]}: ${resultText(t)}` })),
    ...departures.map((d) => ({ at: d.startedAt, day: d.day, driver: d.driver, what: departureText(d), detail: `Veículo ${d.vehicle.plate}${d.vehicle.prefix ? ` · ${d.vehicle.prefix}` : ''}` })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const issues: ExcelSheet = {
    sheet: 'Pendências', ...table, ...(items.length ? { filterColumns: 6 } : {}), columns: widths([12, 9, 32, 13, 44, 44]),
    data: [
      ...title('Pendências do bafômetro', 6),
      header(['Data', 'Hora', 'Motorista', 'Matrícula', 'Pendência', 'Detalhe']),
      ...(items.length
        ? items.map((i): Row => [cell(date(i.day)), cell(time(i.at), CENTER), cell(i.driver.name, BOLD), cell(i.driver.matricula), cell(i.what, ALERT), cell(i.detail)])
        : [span('Nenhuma pendência neste período.', 6, { textColor: BRAND_DARK, indent: 1, align: 'left' })]),
    ],
  };

  const today = localIsoToday();
  const equipment: ExcelSheet = {
    sheet: 'Aparelhos', ...table, columns: widths([20, 20, 20, 18, 22, 12, 18]),
    data: [
      ...title('Aparelhos de bafômetro', 7),
      header(['Marca', 'Modelo', 'Nº de série', 'Calibração até', 'Situação da calibração', 'Cadastro', '#Testes no período']),
      ...(devices.length
        ? devices.map((d): Row => {
            const state = calibrationState(d.calibrationExpiresAt, today);
            return [cell(d.brand, BOLD), cell(d.model), cell(d.serialNumber), cell(d.calibrationExpiresAt ? date(d.calibrationExpiresAt) : ''), cell(CALIBRATION_LABEL[state], state === 'OK' ? {} : ALERT), cell(d.isActive ? 'Ativo' : 'Inativo'), cell(rows.filter((t) => t.device?.id === d.id).length)];
          })
        : [span('Nenhum aparelho cadastrado.', 7, { textColor: BRAND_DARK, indent: 1, align: 'left' })]),
    ],
  };

  return [summary, people, records, issues, equipment];
}

export async function downloadBreathExcel(tests: BreathTest[], departures: BreathDeparture[], devices: BreathDevice[], context: ExcelContext, now = new Date()): Promise<void> {
  await downloadXlsx(breathSheets(tests, departures, devices, context, now), `bafometro-${format(now, 'yyyy-MM-dd')}.xlsx`);
}
