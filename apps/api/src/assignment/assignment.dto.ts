/** Validações dos pedidos da escala (o que o portal e o app mandam para a API). */
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LEGEND_COLORS, LEGEND_KINDS, type LegendColor, type LegendKind } from './schedule-utils';

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const DAY_MESSAGE = 'Data inválida. Use AAAA-MM-DD.';

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export class AssignmentDayQuery {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  day: string;
}

/** Escala de um motorista num dia. Tudo vazio apaga a escala dele naquele dia. */
export class SaveAssignmentDto {
  /** Sigla de trabalho da legenda da empresa para o dia (ex.: TR = treinamento). Vazio: T. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  code?: string | null;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  day: string;

  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId: string;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  destinationName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  /** Turno previsto: "07:00" e "16:00" (fim antes do início = termina no dia seguinte). */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftEnd?: string | null;

  /** Horário de almoço (intervalo para refeição): "11:00" e "12:00". */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakEnd?: string | null;

  /** Gravar mesmo fora da lei: quem pede assume o risco, com a justificativa em [riskNote]. */
  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export const MONTH_PATTERN = /^\d{4}-\d{2}$/;

export class AssignmentCandidatesQuery {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  day: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  start?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  end?: string;
}

export class ContinueMonthDto {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  /** Só estes motoristas (ex.: os que ficaram de fora, para continuar assumindo o risco). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds?: string[];

  /** Continuar mesmo fora da lei: quem pede assume o risco, com a justificativa em [riskNote]. */
  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export class FrontMembersQuery {
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId: string;

  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;
}

export class AutoShiftDto {
  @IsUUID('all', { message: 'Colaborador inválido.' })
  driverId: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  start: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  end: string;
}

/** Turno da operação (24 h): quantas pessoas ele precisa todos os dias. */
export class PlanShiftDto {
  @Matches(/^[A-D]$/, { message: 'Turno inválido.' })
  key: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  start: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  end: string;

  @IsInt({ message: 'Informe quantas pessoas o turno precisa.' })
  @Min(1)
  @Max(50)
  need: number;

  /** Almoço do turno (opcional): "11:00" e "12:00". */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakEnd?: string | null;
}

/** Pessoa fixa: turno, escala e horário (sem horário, o do turno). */
export class PlanMemberDto {
  @IsUUID('all', { message: 'Colaborador inválido.' })
  driverId: string;

  /** Turno (A a D) quando a escala usa turnos; sem turnos, vale o horário da pessoa ([start] e [end]). */
  @IsOptional()
  @Matches(/^[A-D]$/, { message: 'Turno inválido.' })
  shiftKey?: string;

  /** Frente da pessoa (obrigatória quando a escala tem mais de uma frente). */
  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string;

  @IsString()
  @MaxLength(5)
  scale: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  start?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  end?: string;

  /** Almoço da pessoa (opcional): "11:00" e "12:00". */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakStart?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakEnd?: string;
}

/** Limpar a escala do mês a partir de um dia (toda ou só de uma frente). Guarda uma cópia antes. */
export class ClearScheduleDto {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Dia inválido.' })
  from?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string;
}

export class SnapshotsQuery {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;
}

/** Escala do mês por cobertura: frente, turnos, equipe, folguistas. Sem [confirm], só a prévia (nada é gravado). */
export class PlanMonthDto {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  /** Uma frente (compatibilidade) ou várias em [workFrontIds]. */
  @IsOptional()
  @IsUUID('all', { message: 'Escolha a frente de trabalho.' })
  workFrontId?: string;

  /** Frentes da escala: o folguista circula entre elas, cobrindo a folga de quem estiver de folga no dia. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true, message: 'Frente de trabalho inválida.' })
  workFrontIds?: string[];

  /** Refazer a partir deste dia (padrão: hoje, ou o dia 1 de um mês futuro). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Dia inválido.' })
  from?: string;

  /**
   * Turnos com quantas pessoas cada um precisa por dia (opcional). Sem eles, cada horário cadastrado nas pessoas vira
   * um posto da frente, com uma vaga por pessoa fixa nele: na folga dela, o folguista cobre aquele horário.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => PlanShiftDto)
  shifts?: PlanShiftDto[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos uma pessoa.' })
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => PlanMemberDto)
  members: PlanMemberDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('all', { each: true, message: 'Folguista inválido.' })
  reliefIds?: string[];

  /** true: mantém os dias ajustados à mão (depois desta versão); false (padrão): refaz tudo a partir do dia escolhido. */
  @IsOptional()
  @IsBoolean()
  keepManual?: boolean;

  @IsOptional()
  @IsBoolean()
  confirm?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export class AutoScheduleDto {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um motorista.' })
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds: string[];

  /** Escala para quem não tem uma escolhida (padrão 5X2). */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  defaultScale?: string;

  /** Turno para quem não tem um anterior (padrão 07:00–16:00). */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftStart?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftEnd?: string;

  /** true: folgas espalhadas na semana (operação todos os dias); false: folgas no fim de semana. */
  @IsOptional()
  @IsBoolean()
  spread?: boolean;

  /** Frente de trabalho de todos os dias gerados (sem ela, cada um fica na frente do último dia na escala). */
  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string;

  /**
   * true (padrão no portal): refaz o mês de quem já tem dias, a partir de hoje (dias passados não mudam), para a
   * escala ficar no padrão escolhido com as folgas certas. false: só preenche os dias vazios.
   */
  @IsOptional()
  @IsBoolean()
  replace?: boolean;

  /** Jornada de cada colaborador (sem ela: o turno do último dia na escala, ou o turno padrão). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => AutoShiftDto)
  shifts?: AutoShiftDto[];

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

export class WorkScaleDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um colaborador.' })
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(10)
  scale?: string | null;
}

/** Frente de trabalho de um ou mais colaboradores nos dias de escala de um mês (a partir de um dia, se quiser). */
/** Veículo (frota/placa) de colaboradores nos dias de escala do mês, a partir de um dia. Vazio tira o veículo. */
export class VehicleMonthDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um colaborador.' })
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds: string[];

  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from?: string;
}

/** Turno (diurno, noturno...) de colaboradores nos dias de escala do mês, a partir de um dia. */
export class ShiftMonthDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um colaborador.' })
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds: string[];

  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  start: string;

  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  end: string;

  @IsOptional()
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from?: string;

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}

/** Legenda da escala editada pela empresa. */
export class LegendDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => LegendItemDto)
  items: LegendItemDto[];
}

export class LegendItemDto {
  @IsString()
  @MaxLength(8, { message: 'Sigla com até 8 letras.' })
  code: string;

  @IsString()
  @MaxLength(120, { message: 'Descrição com até 120 letras.' })
  label: string;

  /** Só nas siglas da empresa: AUSENCIA (férias, atestado...) ou TRABALHO (treinamento...). Sem ele: ausência. */
  @IsOptional()
  @IsIn(LEGEND_KINDS, { message: 'Tipo da sigla inválido.' })
  kind?: LegendKind | null;

  @IsOptional()
  @IsIn(LEGEND_COLORS, { message: 'Cor da sigla inválida.' })
  color?: LegendColor | null;

  /** Só em F, T e turnos (T1...): a sigla que aparece no lugar (ex.: FG para folga). Vazio: a própria. */
  @IsOptional()
  @IsString()
  @MaxLength(8, { message: 'Sigla com até 8 letras.' })
  alias?: string | null;

  /** Só nas siglas da empresa: a sigla antiga, quando a empresa trocou a sigla (os dias com a antiga passam para a nova). */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  from?: string | null;
}

/** Marca (ou tira, com code vazio) uma ausência da legenda num período do colaborador. */
export class ScheduleMarkDto {
  @IsUUID('all', { message: 'Colaborador inválido.' })
  driverId: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  to: string;

  /** Sigla de ausência da legenda. Vazio: tira as marcas do período. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  code?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  /** Há dias de trabalho no período: trocar pela ausência (sem isso, a API recusa e diz quantos são). */
  @IsOptional()
  @IsBoolean()
  replaceWork?: boolean;
}

export class WorkFrontMonthDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um colaborador.' })
  @ArrayMaxSize(300)
  @IsUUID('all', { each: true, message: 'Colaborador inválido.' })
  driverIds: string[];

  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId: string;

  @IsOptional()
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from?: string;
}

export class AssignmentMonthQuery {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;
}

/** Escala de um motorista em vários dias de uma vez (ex.: o mês todo, de segunda a sábado). */
export class BulkAssignmentDto {
  /** Sigla de trabalho da legenda da empresa para o dia (ex.: TR = treinamento). Vazio: T. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  code?: string | null;

  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  to: string;

  /** Dias da semana: 0 = domingo ... 6 = sábado. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um dia da semana.' })
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays: number[];

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  destinationName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  /** Turno previsto: "07:00" e "16:00" (fim antes do início = termina no dia seguinte). */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftEnd?: string | null;

  /** Horário de almoço (intervalo para refeição): "11:00" e "12:00". */
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakEnd?: string | null;

  /** Gravar mesmo fora da lei: quem pede assume o risco, com a justificativa em [riskNote]. */
  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;

  /** true: substitui a escala que já existe nesses dias; false: só preenche os dias vazios. */
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;

  /** true: apaga a escala do motorista nesses dias (os outros campos são ignorados). */
  @IsOptional()
  @IsBoolean()
  clear?: boolean;
}

export class CopyAssignmentsDto {
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from: string;

  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  to: string;
}

/** Lançar (ou tirar) a escala de um mês no app dos colaboradores. */
export class SchedulePublicationDto {
  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  @IsBoolean()
  published: boolean;
}

/**
 * Dias de trabalho de um colaborador no mês, marcados um a um: os dias da lista ficam como trabalho; os outros do
 * período ficam de folga (a escala deles é apagada). Dias com ausência marcada (férias, atestado...) não mudam.
 */
export class WorkDaysDto {
  @IsUUID('all', { message: 'Colaborador inválido.' })
  driverId: string;

  @Matches(MONTH_PATTERN, { message: 'Mês inválido. Use AAAA-MM.' })
  month: string;

  /** Ajusta só a partir deste dia (os anteriores ficam como estão). Vazio: o mês inteiro. */
  @IsOptional()
  @Matches(DAY_PATTERN, { message: DAY_MESSAGE })
  from?: string | null;

  /** Dias de trabalho ("2026-12-07"...). Lista vazia: o colaborador fica de folga no período inteiro. */
  @IsArray()
  @ArrayMaxSize(31)
  @Matches(DAY_PATTERN, { each: true, message: DAY_MESSAGE })
  workDays: string[];

  /** Sigla de trabalho da legenda (ex.: TR). Vazio: T. Vale para os dias novos (e os que já tinham, com [applyToKept]). */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  code?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário inválido. Use HH:MM.' })
  shiftEnd?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakStart?: string | null;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'Horário de almoço inválido. Use HH:MM.' })
  breakEnd?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  /** true: o horário, o veículo e a frente também valem para os dias que já tinham escala. false: esses ficam como estão. */
  @IsOptional()
  @IsBoolean()
  applyToKept?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptRisk?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  riskNote?: string | null;
}
