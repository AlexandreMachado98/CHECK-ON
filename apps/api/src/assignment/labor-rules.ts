/**
 * Conferência da escala dos motoristas pela legislação trabalhista e de trânsito vigente.
 *
 * Fontes (resumo; o texto oficial prevalece e a empresa deve confirmar com o jurídico):
 * - Constituição, art. 7º, com a EC 141/2026 (fim da escala 6x1): a partir de 16/12/2026, até 42 h por semana e
 *   dois dias de descanso semanal remunerado (média de dois por semana no mês e pelo menos um a cada sete dias),
 *   um deles preferencialmente aos domingos; 40 h por semana um ano depois. Limite diário: 8 h.
 * - CLT, arts. 235-A a 235-H (motorista profissional, Lei 13.103/2015), com os pontos derrubados pelo STF na ADI 5322
 *   (2023): jornada de 8 h com até 2 h extras (até 4 h só por convenção ou acordo coletivo); intervalo de 1 h para
 *   refeição; 11 h de descanso entre jornadas, sem fracionar; descanso semanal de 35 h (24 h + 11 h), sem acumular.
 * - CLT, arts. 66, 67 e 71; Lei 605/1949 (repouso semanal remunerado, preferencialmente aos domingos).
 * - Código de Trânsito, art. 67-C: no máximo 5 h 30 de direção contínua; 30 min de descanso a cada 6 h (carga) ou a
 *   cada 4 h (passageiros). É controle da viagem, não da escala: vai como observação na impressão.
 */

export type Severity = 'ERRO' | 'ALERTA';

export interface ScheduleDay {
  /** "2026-12-07". */
  day: string;
  /** "07:00" e "16:00". Sem horário: o dia conta como trabalhado, mas sem conferir as horas. */
  start?: string | null;
  end?: string | null;
  /** Horário de almoço (intervalo para refeição), ex.: "11:00" e "12:00". Sem ele, o mínimo da lei é descontado. */
  breakStart?: string | null;
  breakEnd?: string | null;
}

export interface Issue {
  code: keyof typeof RULES;
  severity: Severity;
  day: string | null;
  message: string;
}

/** Cada regra conferida: a lei, o que ela diz e o que a empresa arrisca ao descumprir. */
export const RULES = {
  DOMINGO_7_SEMANAS: {
    title: 'Muitas semanas sem folga no domingo',
    law: 'CLT, art. 67; Portaria MTE 417/1966 (escala de revezamento); Lei 10.101/2000, art. 6º (comércio: a cada 3 semanas)',
    rule: 'Na escala de revezamento, a folga semanal precisa cair no domingo pelo menos uma vez a cada 7 semanas.',
    penalty: 'Domingo trabalhado sem a folga correspondente é pago em dobro (Súmula 146 do TST); multa administrativa na fiscalização.',
  },
  INTERVALO_CURTO: {
    title: 'Intervalo para refeição menor que o mínimo',
    law: 'CLT, arts. 71 e 235-C, §2º',
    rule: 'Jornada acima de 6 horas: intervalo de pelo menos 1 hora. Entre 4 e 6 horas: 15 minutos. O intervalo não conta como hora trabalhada.',
    penalty: 'O tempo de intervalo que faltou é pago como hora extra, com acréscimo de 50% (CLT, art. 71, §4º).',
  },
  FORA_DA_ESCALA: {
    title: 'Trabalho fora da escala cadastrada',
    law: 'Organização da escala (não é regra da lei)',
    rule: 'O colaborador está trabalhando num ritmo diferente da escala cadastrada para ele (por exemplo, 5 dias seguidos numa 4x2). Isso desorganiza as folgas e a cobertura da equipe.',
    penalty: 'Sem multa por si só, mas costuma gerar folgas desiguais, turnos descobertos e horas extras. Ajuste o dia ou gere a escala de novo pela Escala automática.',
  },
  JORNADA_EXTRA: {
    title: 'Horas extras no dia',
    law: 'CLT, art. 235-C (Lei 13.103/2015); Constituição, art. 7º, XIII e XVI',
    rule: 'A jornada do motorista é de 8 horas por dia. Pode ter até 2 horas extras por dia, pagas com adicional de pelo menos 50%.',
    penalty: 'Horas extras com adicional de no mínimo 50% e reflexos (férias, 13º, FGTS, DSR); horas extras habituais podem gerar ações trabalhistas.',
  },
  JORNADA_EXCEDIDA: {
    title: 'Jornada acima do limite legal',
    law: 'CLT, art. 235-C (Lei 13.103/2015) e art. 59',
    rule: 'Mais de 10 horas de trabalho no dia só com convenção ou acordo coletivo, e nunca acima de 12 horas (8 h + 4 h extras).',
    penalty: 'Multa administrativa da fiscalização do trabalho por empregado (CLT, art. 75; dobra na reincidência); horas extras com adicional; indenização por dano existencial ou moral por jornada exaustiva; responsabilidade da empresa em acidente causado por fadiga.',
  },
  INTERJORNADA: {
    title: 'Descanso entre jornadas menor que 11 horas',
    law: 'CLT, arts. 66 e 235-C, §3º; STF, ADI 5322 (fracionamento derrubado)',
    rule: 'Entre o fim de uma jornada e o início da seguinte, o motorista precisa de 11 horas seguidas de descanso, sem fracionar.',
    penalty: 'As horas que faltaram no descanso são pagas como extras, com adicional de 50% (TST, OJ 355 da SDI-1); multa administrativa; risco de fadiga ao volante e de responsabilidade em acidente.',
  },
  SEM_FOLGA_7_DIAS: {
    title: 'Sete dias seguidos sem folga',
    law: 'Constituição, art. 7º, XV (EC 141/2026); Lei 605/1949; CLT, art. 67',
    rule: 'O motorista precisa de pelo menos um dia de folga a cada sete dias.',
    penalty: 'O dia de repouso trabalhado é pago em dobro (Lei 605/1949, art. 9º; TST, Súmula 146); multa administrativa; com a EC 141/2026, risco de autuação e de ação coletiva do Ministério Público do Trabalho.',
  },
  FOLGAS_SEMANAIS: {
    title: 'Menos de duas folgas por semana (fim da escala 6x1)',
    law: 'Constituição, art. 7º, XV, com a EC 141/2026 (vale a partir de 16/12/2026)',
    rule: 'A partir de 16/12/2026, o motorista tem direito a dois dias de descanso semanal remunerado: média de duas folgas por semana no mês e pelo menos uma a cada sete dias. A escala 6x1 deixou de ser permitida.',
    penalty: 'Folgas não concedidas pagas em dobro; multa administrativa por empregado; nulidade de cláusula de acordo coletivo incompatível; ações trabalhistas individuais e coletivas.',
  },
  HORAS_SEMANA: {
    title: 'Horas na semana acima do limite',
    law: 'Constituição, art. 7º, XIII, com a EC 141/2026: 44 h até 15/12/2026, 42 h a partir de 16/12/2026 e 40 h a partir de 16/12/2027',
    rule: 'As horas que passam do limite semanal são horas extras e precisam ser pagas com adicional.',
    penalty: 'Horas extras com adicional de no mínimo 50% e reflexos; habitualidade pode gerar condenação trabalhista e dano existencial.',
  },
  DSR_35H: {
    title: 'Folga com menos de 35 horas de descanso',
    law: 'CLT, art. 235-D e art. 66 + 67 (TST, Súmula 110); STF, ADI 5322',
    rule: 'Na folga semanal, o descanso é de 24 horas mais as 11 horas entre jornadas: 35 horas seguidas, sem acumular folgas para depois.',
    penalty: 'Horas que faltaram pagas como extras (TST, Súmula 110); repouso não concedido pago em dobro; multa administrativa.',
  },
  SEM_DOMINGO: {
    title: 'Nenhuma folga no domingo no mês',
    law: 'Lei 605/1949, art. 1º; EC 141/2026 ("preferencialmente aos domingos")',
    rule: 'O repouso semanal deve cair preferencialmente no domingo. Sem nenhum domingo de folga no mês, a empresa precisa de justificativa (atividade que exige trabalho aos domingos e escala de revezamento).',
    penalty: 'Risco de autuação pela fiscalização do trabalho e de pagamento em dobro dos domingos trabalhados sem a folga compensatória.',
  },
  SEM_HORARIO: {
    title: 'Dia sem horário',
    law: 'CLT, art. 74 (controle de jornada)',
    rule: 'Sem início e fim, o sistema não consegue conferir a jornada, o descanso entre jornadas e as horas da semana.',
    penalty: 'Sem controle de jornada, a empresa perde a prova em ação trabalhista (TST, Súmula 338).',
  },
} as const;

/** Observações que vão na impressão (não dependem só da escala). */
export const PRINT_NOTES = [
  {
    title: 'Tempo de direção (Código de Trânsito, art. 67-C)',
    text: 'É proibido dirigir mais de 5 h 30 seguidas. Descanso de 30 minutos a cada 6 horas no transporte de carga, ou a cada 4 horas no transporte de passageiros, que pode ser fracionado. Infração média, com multa e retenção do veículo até o motorista cumprir o descanso (CTB, art. 230, XXIII).',
  },
  {
    title: 'Intervalo para refeição (CLT, arts. 71 e 235-C, §2º)',
    text: 'Jornada acima de 6 horas: pelo menos 1 hora de intervalo, que não entra nas horas trabalhadas. O tempo suprimido é pago com acréscimo de 50% (CLT, art. 71, §4º).',
  },
  {
    title: 'Fim da escala 6x1 (EC 141/2026)',
    text: 'A partir de 16/12/2026: até 42 horas por semana e dois dias de descanso semanal remunerado, sem redução de salário. A partir de 16/12/2027: até 40 horas. Acordos coletivos incompatíveis perdem a validade. A regulamentação ainda está em andamento: confirme as regras do seu acordo coletivo com o jurídico.',
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;
export const EC141_START = '2026-12-16';
export const EC141_40H = '2027-12-16';

/**
 * Escalas de trabalho que o gestor pode escolher. [daily]: jornada padrão em horas (já sem o intervalo), usada no
 * dia sem horário informado. [until]: último dia em que a escala é permitida (fim da 6x1 com a EC 141/2026).
 * [agreement]: precisa de acordo ou convenção coletiva.
 */
export const WORK_SCALES = [
  { code: '5X2', label: '5x2 — 5 dias de trabalho e 2 de folga', daily: 8, until: null, agreement: false, note: 'Escala padrão: duas folgas por semana, como pede a EC 141/2026.' },
  { code: '4X3', label: '4x3 — 4 dias de trabalho e 3 de folga', daily: 10, until: null, agreement: true, note: 'Jornada de 10 h por dia com compensação de horas: precisa de acordo de compensação.' },
  { code: '4X2', label: '4x2 — 4 dias de trabalho e 2 de folga', daily: 8, until: null, agreement: false, note: 'Folgas rotativas; média acima de duas folgas por semana.' },
  { code: '12X36', label: '12x36 — 12 h de trabalho e 36 h de descanso', daily: 11, until: null, agreement: true, note: 'CLT, art. 59-A: precisa de acordo ou convenção coletiva. 11 h de trabalho (12 h com 1 h de intervalo).' },
  { code: '1X1', label: '1x1 — um dia de trabalho e um de folga (turno de 12 h)', daily: 11, until: null, agreement: true, note: 'Na prática é a 12x36: precisa de acordo ou convenção coletiva.' },
  { code: '6X1', label: '6x1 — 6 dias de trabalho e 1 de folga', daily: 7.33, until: '2026-12-15', agreement: false, note: 'Permitida até 15/12/2026. A EC 141/2026 exige duas folgas por semana.' },
  { code: '5X1', label: '5x1 — 5 dias de trabalho e 1 de folga', daily: 7.33, until: '2026-12-15', agreement: false, note: 'Menos de duas folgas por semana em média: permitida até 15/12/2026.' },
  { code: '6X2', label: '6x2 — 6 dias de trabalho e 2 de folga', daily: 7.33, until: '2026-12-15', agreement: false, note: 'Média abaixo de duas folgas por semana: permitida até 15/12/2026.' },
] as const;

export type WorkScaleCode = (typeof WORK_SCALES)[number]['code'];
export const scaleOf = (code?: string | null) => WORK_SCALES.find((s) => s.code === code) ?? null;

/** Limite de horas do mês: o limite de cada semana dividido pelos dias, somado dia a dia. */
export function monthLimit(days: string[]): number {
  return Math.round(days.reduce((sum, day) => sum + weeklyLimit(day) / 7, 0) * 10) / 10;
}

/** Limite de horas na semana que começa em [day]. */
export function weeklyLimit(day: string): number {
  if (day >= EC141_40H) return 40;
  if (day >= EC141_START) return 42;
  return 44;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Início e fim do turno em ms desde a época; fim antes do início = termina no dia seguinte. */
function shiftWindow(entry: ScheduleDay): { start: number; end: number } | null {
  if (!entry.start || !entry.end) return null;
  const base = Date.parse(`${entry.day}T00:00:00Z`);
  const start = base + minutes(entry.start) * 60_000;
  let end = base + minutes(entry.end) * 60_000;
  if (end <= start) end += DAY_MS;
  return { start, end };
}

/** Intervalo mínimo da lei (horas) para um turno de [total] horas: 1 h acima de 6 h; 15 min entre 4 h e 6 h. */
export const minimumBreak = (total: number) => (total > 6 ? 1 : total > 4 ? 0.25 : 0);

/** Duração do almoço informado (horas), ou null sem horário. Fim antes do início = passa da meia-noite. */
export function breakHours(entry: ScheduleDay): number | null {
  if (!entry.breakStart || !entry.breakEnd) return null;
  let diff = minutes(entry.breakEnd) - minutes(entry.breakStart);
  if (diff < 0) diff += 1440;
  return diff / 60;
}

/** Horas trabalhadas no turno: tira o almoço informado (ou, sem ele, o mínimo da lei). */
export function workedHours(entry: ScheduleDay): number | null {
  const w = shiftWindow(entry);
  if (!w) return null;
  const total = (w.end - w.start) / 3_600_000;
  const pause = breakHours(entry) ?? minimumBreak(total);
  return Math.round((total - pause) * 100) / 100;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const fmt = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const hours = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} h`;

/**
 * Confere a escala de um motorista no período [from, to] (dias trabalhados em [entries]; dia sem escala = folga).
 * [context]: dias trabalhados antes de [from] (até 7), para conferir a virada do período.
 */
export function checkSchedule(entries: ScheduleDay[], from: string, to: string, context: ScheduleDay[] = []): Issue[] {
  const issues: Issue[] = [];
  const all = [...context, ...entries].sort((a, b) => a.day.localeCompare(b.day));
  const byDay = new Map(all.map((e) => [e.day, e]));
  const inRange = (day: string) => day >= from && day <= to;

  // Jornada do dia.
  let withoutTime = 0;
  for (const e of entries) {
    const h = workedHours(e);
    if (h == null) {
      withoutTime++;
      continue;
    }
    const lunch = breakHours(e);
    const w = shiftWindow(e)!;
    const need = minimumBreak((w.end - w.start) / 3_600_000);
    if (lunch != null && lunch < need) issues.push({ code: 'INTERVALO_CURTO', severity: 'ALERTA', day: e.day, message: `${fmt(e.day)}: almoço de ${Math.round(lunch * 60)} min (${e.breakStart}–${e.breakEnd}); o mínimo para esta jornada é ${need === 1 ? '1 h' : '15 min'}.` });
    if (h > 10) issues.push({ code: 'JORNADA_EXCEDIDA', severity: 'ERRO', day: e.day, message: `${fmt(e.day)}: ${hours(h)} de trabalho (${e.start}–${e.end}, já sem o intervalo). Acima de 10 h só com acordo coletivo e nunca acima de 12 h.` });
    else if (h > 8) issues.push({ code: 'JORNADA_EXTRA', severity: 'ALERTA', day: e.day, message: `${fmt(e.day)}: ${hours(h)} de trabalho (${hours(h - 8)} extras).` });
  }
  if (withoutTime) issues.push({ code: 'SEM_HORARIO', severity: 'ALERTA', day: null, message: `${withoutTime} ${withoutTime === 1 ? 'dia sem horário' : 'dias sem horário'}: informe início e fim para conferir a jornada e os descansos.` });

  // Descanso entre jornadas (dias seguidos) e folga com 35 h.
  for (let i = 1; i < all.length; i++) {
    const prev = shiftWindow(all[i - 1]);
    const cur = shiftWindow(all[i]);
    if (!prev || !cur || !inRange(all[i].day)) continue;
    const gapHours = (cur.start - prev.end) / 3_600_000;
    const daysApart = Math.round((Date.parse(`${all[i].day}T00:00:00Z`) - Date.parse(`${all[i - 1].day}T00:00:00Z`)) / DAY_MS);
    if (daysApart === 1 && gapHours < 11) {
      issues.push({ code: 'INTERJORNADA', severity: 'ERRO', day: all[i].day, message: `${fmt(all[i].day)}: só ${hours(Math.max(0, gapHours))} de descanso desde o fim da jornada anterior (mínimo 11 h seguidas).` });
    } else if (daysApart === 2 && gapHours < 35) {
      issues.push({ code: 'DSR_35H', severity: 'ERRO', day: addDays(all[i - 1].day, 1), message: `Folga de ${fmt(addDays(all[i - 1].day, 1))}: ${hours(gapHours)} de descanso (mínimo 35 h: 24 h de folga + 11 h entre jornadas).` });
    }
  }

  // Sete dias seguidos sem folga.
  let streak = 0;
  for (let day = addDays(from, -6); day <= to; day = addDays(day, 1)) {
    streak = byDay.has(day) ? streak + 1 : 0;
    if (streak >= 7 && inRange(day)) {
      issues.push({ code: 'SEM_FOLGA_7_DIAS', severity: 'ERRO', day, message: `${fmt(day)}: ${streak} dias seguidos de trabalho, sem folga (precisa de uma folga a cada 7 dias).` });
      streak = 0;
    }
  }

  // Semanas de segunda a domingo dentro do período: folgas (EC 141) e horas.
  let monday = addDays(from, -((weekdayOf(from) + 6) % 7));
  // Para a média da EC 141 só contam as semanas inteiras a partir de 16/12/2026.
  let restTotal = 0;
  let weeksCounted = 0;
  for (; monday <= to; monday = addDays(monday, 7)) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    if (!week.every(inRange)) continue; // semana inteira no período: as parciais não dá para julgar
    const worked = week.filter((d) => byDay.has(d));
    const rest = 7 - worked.length;
    const sunday = week[6];
    if (monday >= EC141_START) {
      restTotal += rest;
      weeksCounted++;
    }
    if (monday >= EC141_START && rest < 2) {
      issues.push({ code: 'FOLGAS_SEMANAIS', severity: 'ALERTA', day: monday, message: `Semana de ${fmt(monday)} a ${fmt(sunday)}: ${rest} ${rest === 1 ? 'folga' : 'folgas'} (a lei pede média de 2 por semana no mês).` });
    }
    const h = worked.map((d) => workedHours(byDay.get(d)!)).filter((n): n is number => n != null);
    const limit = weeklyLimit(monday);
    const total = h.reduce((s, n) => s + n, 0);
    if (h.length && total > limit) issues.push({ code: 'HORAS_SEMANA', severity: 'ALERTA', day: monday, message: `Semana de ${fmt(monday)} a ${fmt(sunday)}: ${hours(total)} de trabalho (limite ${limit} h; ${hours(total - limit)} extras).` });
  }
  // Média de duas folgas por semana no mês (EC 141): abaixo disso é escala 6x1, que deixou de ser permitida.
  if (weeksCounted && restTotal / weeksCounted < 2) {
    issues.push({ code: 'FOLGAS_SEMANAIS', severity: 'ERRO', day: null, message: `Média de ${(restTotal / weeksCounted).toFixed(1).replace('.', ',')} folga por semana no período: a EC 141/2026 exige média de 2 (fim da escala 6x1).` });
  }

  // Domingo de folga no período.
  const sundays: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (weekdayOf(day) === 0) sundays.push(day);
  if (sundays.length >= 4 && sundays.every((d) => byDay.has(d))) {
    issues.push({ code: 'SEM_DOMINGO', severity: 'ALERTA', day: null, message: 'Nenhuma folga no domingo no período (o repouso deve ser preferencialmente aos domingos).' });
  }
  return issues;
}

/** As regras citadas nos problemas, para mostrar a lei, o que ela diz e as penalidades. */
export function rulesFor(issues: Issue[]) {
  const codes = [...new Set(issues.map((i) => i.code))];
  return codes.map((code) => ({ code, ...RULES[code] }));
}

/**
 * Confere se o ritmo trabalhado segue a escala cadastrada (ex.: 4x2 = 4 dias de trabalho e 2 de folga).
 * Escalas de 7 dias (5x2, 4x3): no máximo [on] dias trabalhados em cada semana (segunda a domingo) inteira no mês,
 * porque a folga anda pela semana. As outras (4x2, 6x2...): cada sequência de trabalho com no máximo [on] dias e
 * cada folga entre duas sequências com pelo menos [off] dias. [context]: dias antes do mês (para a primeira sequência).
 */
export function scaleRhythmIssues(scale: string | null | undefined, worked: string[], first: string, last: string, context: string[] = []): Issue[] {
  const m = /^(\d)X(\d)$/.exec((scale ?? '').toUpperCase());
  if (!m) return [];
  const on = Number(m[1]);
  const off = Number(m[2]);
  const label = `${on}x${off}`;
  const set = new Set([...context, ...worked]);
  const issues: Issue[] = [];
  const day0 = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
  const iso = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
  const fmtD = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  if (on + off === 7) {
    // Semanas inteiras dentro do mês: segunda (dia 1970-01-05 é segunda) a domingo.
    for (let n = day0(first); n + 6 <= day0(last); n++) {
      if ((n + 3) % 7 !== 0) continue;
      const week = Array.from({ length: 7 }, (_, k) => iso(n + k));
      const count = week.filter((d) => set.has(d)).length;
      if (count > on) issues.push({ code: 'FORA_DA_ESCALA', severity: 'ALERTA', day: week[0], message: `Semana de ${fmtD(week[0])} a ${fmtD(week[6])}: ${count} dias de trabalho (escala ${label}: ${on}).` });
    }
    return issues;
  }
  // Sequências de trabalho e folgas entre elas.
  const start = Math.min(day0(first), ...context.map(day0));
  const runs: { from: number; to: number }[] = [];
  for (let n = start; n <= day0(last); n++) {
    if (!set.has(iso(n))) continue;
    const prev = runs[runs.length - 1];
    if (prev && prev.to === n - 1) prev.to = n;
    else runs.push({ from: n, to: n });
  }
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (iso(r.to) < first) continue;
    const length = r.to - r.from + 1;
    if (length > on) issues.push({ code: 'FORA_DA_ESCALA', severity: 'ALERTA', day: iso(r.from), message: `${fmtD(iso(r.from))} a ${fmtD(iso(r.to))}: ${length} dias seguidos de trabalho (escala ${label}: ${on}).` });
    const next = runs[i + 1];
    if (next) {
      const gap = next.from - r.to - 1;
      if (gap < off && iso(next.from) >= first && iso(next.from) <= last) issues.push({ code: 'FORA_DA_ESCALA', severity: 'ALERTA', day: iso(r.to + 1), message: `Folga de ${fmtD(iso(r.to + 1))}: só ${gap} dia${gap === 1 ? '' : 's'} (escala ${label}: ${off}).` });
    }
  }
  return issues;
}

/**
 * Domingos seguidos trabalhados: alerta quando alguém chega a [limit] semanas sem folga no domingo dentro do mês.
 * [worked]: dias trabalhados (inclusive antes do mês, para contar a sequência que vem de trás).
 */
export function sundayStreakIssues(worked: string[], first: string, last: string, limit = 7): Issue[] {
  const set = new Set(worked);
  const back = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  for (let n = 0, d = first; d <= last; n++, d = back(first, -n)) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0 || !set.has(d)) continue;
    let streak = 0;
    for (let s = d; set.has(s) && streak < 52; s = back(s, 7)) streak++;
    if (streak >= limit) {
      return [{ code: 'DOMINGO_7_SEMANAS', severity: 'ALERTA', day: d, message: `${d.slice(8, 10)}/${d.slice(5, 7)}: ${streak} domingos seguidos de trabalho, sem folga no domingo (o máximo é ${limit - 1}).` }];
    }
  }
  return [];
}
