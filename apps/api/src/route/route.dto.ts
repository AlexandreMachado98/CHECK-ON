import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { ReportQueryDto } from '../dashboard/report-period';
import { MAX_PLACE_LENGTH, ROUTE_KINDS } from './route-rules';

const MAX_KM = 9_999_999;

/** Um trecho da rota (ida ou volta). Aberto (sem chegada) ao sair; fechado ao chegar. O app reenvia o mesmo clientId. */
export class RouteLegDto {
  /** UUID gerado no celular: o envio pode se repetir sem duplicar. */
  @IsUUID('all', { message: 'Identificador do destino inválido.' })
  clientId: string;

  /** Agrupa a ida e a volta da mesma viagem. */
  @IsUUID('all', { message: 'Identificador da viagem inválido.' })
  tripId: string;

  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId: string;

  /** Frente de trabalho escolhida ao iniciar a rota (do contrato do veículo). Vazia nas rotas antigas e nos contratos sem frentes. */
  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string;

  @IsIn(ROUTE_KINDS, { message: 'O destino precisa ser IDA ou VOLTA.' })
  kind: (typeof ROUTE_KINDS)[number];

  /** Ponto de partida (obrigatório na volta). */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_LENGTH * 2)
  originName?: string;

  /** Destino (obrigatório na ida). */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_LENGTH * 2)
  destinationName?: string;

  @IsInt({ message: 'Informe o km inicial (número inteiro).' })
  @Min(0, { message: 'O km inicial não pode ser negativo.' })
  @Max(MAX_KM, { message: 'O km inicial está alto demais. Confira o número.' })
  startKm: number;

  @IsOptional()
  @IsInt({ message: 'Informe o km de chegada (número inteiro).' })
  @Min(0, { message: 'O km de chegada não pode ser negativo.' })
  @Max(MAX_KM, { message: 'O km de chegada está alto demais. Confira o número.' })
  endKm?: number;

  @IsDateString({}, { message: 'Informe a data e hora de início.' })
  startedAt: string;

  @IsOptional()
  @IsDateString({}, { message: 'Data e hora de chegada inválidas.' })
  endedAt?: string;

  /** O motorista corrigiu o destino no app (lugar, frente ou km): o servidor regrava o que já tinha. */
  @IsOptional()
  @IsBoolean()
  edited?: boolean;

  /** O motorista descartou a viagem no app: o servidor apaga o destino (se já tinha). */
  @IsOptional()
  @IsBoolean()
  discarded?: boolean;
}

export class SyncRouteLegsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RouteLegDto)
  legs: RouteLegDto[];
}

/** Relatório de km rodados: o período e o contrato seguem os outros relatórios. */
export class RouteReportQueryDto extends ReportQueryDto {
  @IsOptional()
  @IsUUID('all', { message: 'Motorista inválido.' })
  driverId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string;

  /** Trechos "em andamento" (sem chegada), concluídos ou todos. */
  @IsOptional()
  @IsIn(['ALL', 'OPEN', 'DONE'], { message: 'Situação inválida. Use ALL, OPEN ou DONE.' })
  status?: 'ALL' | 'OPEN' | 'DONE';

  /** Parte do nome do destino ou do ponto de partida. */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_LENGTH)
  place?: string;
}

/**
 * Correção de um trecho pelo gestor no portal: veículo, frente, lugares, km e horários. Também encerra uma rota
 * esquecida (chegada e km de chegada). A justificativa é obrigatória e fica registrada com quem corrigiu.
 */
export class ManagerEditLegDto {
  @IsOptional()
  @IsUUID('all', { message: 'Veículo inválido.' })
  vehicleId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Frente de trabalho inválida.' })
  workFrontId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_LENGTH)
  originName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_LENGTH)
  destinationName?: string | null;

  @IsInt({ message: 'Km de saída inválido.' })
  @Min(0)
  @Max(MAX_KM)
  startKm: number;

  @IsOptional()
  @IsInt({ message: 'Km de chegada inválido.' })
  @Min(0)
  @Max(MAX_KM)
  endKm?: number | null;

  @IsDateString({}, { message: 'Hora de saída inválida.' })
  startedAt: string;

  @IsOptional()
  @IsDateString({}, { message: 'Hora de chegada inválida.' })
  endedAt?: string | null;

  @IsString()
  @MaxLength(300)
  note: string;
}

/** Viagens duplicadas para unificar (2 a 5). dryRun: só mostra como fica. */
export class MergeTripsDto {
  @IsArray()
  @ArrayMinSize(2, { message: 'Escolha pelo menos duas viagens.' })
  @ArrayMaxSize(5, { message: 'Unifique até 5 viagens de cada vez.' })
  @IsUUID('all', { each: true, message: 'Viagem inválida.' })
  tripIds: string[];

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
