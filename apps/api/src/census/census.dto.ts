import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ACTION_STATUSES, EVIDENCE_KINDS, PRIORITIES, QUESTION_TYPES } from './census-rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CensusQuery {
  @IsOptional() @Matches(/^\d{4}$/, { message: 'Ano inválido.' }) year?: string;
  @IsOptional() @IsString() @MaxLength(150) unit?: string;
}

export class CensusQuestionDto {
  @IsString() @MaxLength(40) externalId: string;
  @IsString() @MaxLength(120) section: string;
  @IsInt() @Min(0) @Max(100000) order: number;
  @IsString() @MaxLength(1000) text: string;
  @IsIn(QUESTION_TYPES as unknown as string[], { message: 'Tipo inválido.' }) type: string;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(200, { each: true }) options: string[];
  @IsBoolean() required: boolean;
  @IsOptional() @IsString() @MaxLength(120) indicator?: string | null;
}

export class CensusPatchDto {
  @IsString() @MinLength(3, { message: 'Informe o título do censo.' }) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsOptional() @IsString() @MaxLength(150) unitName?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Data de início inválida.' }) startsAt?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Data de encerramento inválida.' }) endsAt?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) eligibleCount?: number | null;
  @IsOptional() @IsString() @MaxLength(5000) privacyNotice?: string | null;
  @IsOptional() @IsInt() @Min(5, { message: 'O grupo mínimo exibido é 5 pessoas (pode ser maior).' }) @Max(100) minGroupSize?: number;
  @IsOptional() @IsInt() @Min(1) @Max(120) retentionMonths?: number | null;
}

/** Criar (manual ou importado por CSV) ou substituir as perguntas de um rascunho. */
export class CensusDto extends CensusPatchDto {
  @IsOptional() @IsUUID('all') censusId?: string;
  @IsOptional() @IsBoolean() confirmReplace?: boolean;
  @IsOptional() @IsIn(['csv', 'manual']) source?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CensusQuestionDto) questions: CensusQuestionDto[];
}

export class DpoDto {
  @IsString() @MinLength(3, { message: 'Informe o encarregado de dados (DPO).' }) @MaxLength(150) name: string;
  @IsOptional() @IsString() @MaxLength(150) role?: string | null;
  @IsOptional() @IsString() @MaxLength(3000) notes?: string | null;
}

export class CensusValidationDto {
  @IsOptional() @IsString() @MaxLength(150) analystName?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) analysisSummary?: string | null;
  @IsString() @MinLength(3, { message: 'Informe quem valida.' }) @MaxLength(150) validatedByName: string;
  @IsOptional() @IsString() @MaxLength(150) validationRole?: string | null;
  @IsString() @MinLength(10, { message: 'Descreva a decisão da gestão (pelo menos 10 caracteres).' }) @MaxLength(5000) validationDecision: string;
}

export class PublicCensusAnswerDto {
  @IsUUID('all') questionId: string;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(200, { each: true }) values: string[];
  @IsOptional() @IsString() @MaxLength(1000) text?: string | null;
}

export class PublicCensusDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PublicCensusAnswerDto) answers: PublicCensusAnswerDto[];
  /** Identificador aleatório do navegador: vira hash numa tabela à parte, sem ligação com a resposta. */
  @IsString() @MinLength(16) @MaxLength(100) deviceId: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class CensusEvidenceDto {
  @IsOptional() @IsUUID('all') censusId?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsIn(Object.keys(EVIDENCE_KINDS), { message: 'Tipo de evidência inválido.' }) kind: string;
  @IsString() @MinLength(3, { message: 'Informe o título.' }) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(3000) description?: string | null;
  @Matches(DAY, { message: 'Data inválida.' }) date: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) attachmentUrls?: string[];
}

class CensusActionFields {
  @IsOptional() @IsString() @MaxLength(150) indicator?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) opportunity?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) objective?: string | null;
  @IsOptional() @IsString() @MaxLength(500) goal?: string | null;
  @IsOptional() @IsString() @MaxLength(150) owner?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Prazo inválido.' }) dueDate?: string | null;
  @IsOptional() @IsIn(Object.keys(PRIORITIES)) priority?: string;
  @IsOptional() @IsIn(Object.keys(ACTION_STATUSES)) status?: string;
  @IsOptional() @IsString() @MaxLength(3000) evidence?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) evidenceUrls?: string[];
  @IsOptional() @IsString() @MaxLength(3000) effectiveness?: string | null;
}

export class CensusActionPatchDto extends CensusActionFields {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(2000) description?: string;
}

export class CensusActionDto extends CensusActionFields {
  @IsOptional() @IsUUID('all') censusId?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsString() @MinLength(3, { message: 'Descreva a ação.' }) @MaxLength(2000) description: string;
}

/** Corrige só a data de uma evidência já registrada. */
export class EvidenceDateDto {
  @Matches(DAY, { message: 'Data inválida.' }) date: string;
}
