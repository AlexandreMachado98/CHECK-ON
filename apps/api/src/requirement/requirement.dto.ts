import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { CHECK_RESULTS, MAX_FREQUENCY_DAYS, MIN_FREQUENCY_DAYS, REQUIREMENT_INDICATORS, REQUIREMENT_KINDS, REQUIREMENT_SCOPES } from './requirement-rules';

const FREQ_MESSAGE = `A periodicidade da verificação vai de ${MIN_FREQUENCY_DAYS} a ${MAX_FREQUENCY_DAYS} dias.`;

export class CreateRequirementDto {
  @IsIn(REQUIREMENT_KINDS, { message: 'Escolha se o requisito é legal ou contratual.' })
  kind: string;

  @IsString()
  @MinLength(3, { message: 'Descreva o requisito (pelo menos 3 caracteres).' })
  @MaxLength(200)
  title: string;

  @IsString()
  @MinLength(3, { message: 'Informe a fonte: a lei, a norma ou o contrato e a cláusula.' })
  @MaxLength(300)
  source: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(REQUIREMENT_SCOPES)
  scope?: string;

  @IsString()
  @MinLength(2, { message: 'Informe o responsável pelo requisito.' })
  @MaxLength(120)
  responsible: string;

  @Type(() => Number)
  @IsInt({ message: FREQ_MESSAGE })
  @Min(MIN_FREQUENCY_DAYS, { message: FREQ_MESSAGE })
  @Max(MAX_FREQUENCY_DAYS, { message: FREQ_MESSAGE })
  frequencyDays: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidence?: string;

  /** null tira o indicador. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(REQUIREMENT_INDICATORS)
  indicator?: string | null;

  /** Frente de trabalho / contrato. null ou ausente: empresa toda. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  unitId?: string | null;

  /** Primeira verificação (padrão: hoje). */
  @IsOptional()
  @IsDateString({}, { message: 'Data da primeira verificação inválida.' })
  firstCheckAt?: string;
}

export class UpdateRequirementDto {
  @IsOptional() @IsIn(REQUIREMENT_KINDS) kind?: string;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(300) source?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsIn(REQUIREMENT_SCOPES) scope?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) responsible?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: FREQ_MESSAGE })
  @Min(MIN_FREQUENCY_DAYS, { message: FREQ_MESSAGE })
  @Max(MAX_FREQUENCY_DAYS, { message: FREQ_MESSAGE })
  frequencyDays?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(500) evidence?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsIn(REQUIREMENT_INDICATORS) indicator?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() unitId?: string | null;
  /** Remarca a próxima verificação. */
  @IsOptional() @IsDateString() nextCheckAt?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateCheckDto {
  @IsDateString({}, { message: 'Informe a data da verificação.' })
  checkedAt: string;

  @IsIn(CHECK_RESULTS, { message: 'Escolha o resultado: atende, atende parcialmente ou não atende.' })
  result: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6, { message: 'No máximo 6 fotos de evidência por verificação.' })
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  evidenceUrls?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  evidenceRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  actionPlan?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  actionOwner?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Prazo da ação inválido.' })
  actionDueAt?: string;
}

export class CompleteActionDto {
  @IsString()
  @MinLength(5, { message: 'Conte o que foi feito (pelo menos 5 caracteres).' })
  @MaxLength(1000)
  note: string;
}

export class SuggestRequirementsDto {
  /** Frente dos requisitos sugeridos. Ausente: empresa toda (só o administrador). */
  @IsOptional()
  @IsUUID()
  unitId?: string;

  @IsString()
  @MinLength(2, { message: 'Informe o responsável pelos requisitos.' })
  @MaxLength(120)
  responsible: string;
}
