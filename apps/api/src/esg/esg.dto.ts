import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ACTION_STATUSES, CONSULTATION_METHODS, DIMENSIONS, PILLARS, PRIORITIES } from './esg-rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class YearQuery {
  @IsOptional() @Matches(/^\d{4}$/, { message: 'Ano inválido.' }) year?: string;
  /** Filtro opcional por questionário (respostas e resultados). */
  @IsOptional() @IsUUID('all', { message: 'Questionário inválido.' }) surveyId?: string;
  /** Público (sugestão de temas). */
  @IsOptional() @IsUUID('all', { message: 'Público inválido.' }) groupId?: string;
}

export class TopicDto {
  @IsString() @MinLength(1, { message: 'Informe o código do tema.' }) @MaxLength(30) code: string;
  @IsString() @MinLength(2, { message: 'Informe o nome do tema.' }) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsIn(Object.keys(PILLARS), { message: 'Pilar inválido.' }) pillar: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) groupIds?: string[];
  @IsOptional() @IsNumber() @Min(1) @Max(5) impactScore?: number | null;
  @IsOptional() @IsNumber() @Min(1) @Max(5) financialScore?: number | null;
  @IsOptional() @IsString() @MaxLength(60) classification?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
}

export class TopicImportDto {
  /** Ano dos temas (ou ?year= no endereço, como a importação por planilha do portal envia). */
  @IsOptional() @IsInt() @Min(2000) @Max(2100) referenceYear?: number;
  @IsArray() @ArrayMaxSize(500) rows: Record<string, string>[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class GroupDto {
  @IsString() @MinLength(2, { message: 'Informe o nome do público.' }) @MaxLength(120) name: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) weight?: number;
  @IsOptional() @IsString() @MaxLength(1000) keywords?: string | null;
}

export class GroupPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) weight?: number;
  @IsOptional() @IsString() @MaxLength(1000) keywords?: string | null;
}

export class SurveyGroupDto {
  @IsUUID('all') groupId: string;
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) topicIds: string[];
}

export class SurveyDto {
  @IsString() @MinLength(3, { message: 'Informe o título.' }) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(3000) description?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsOptional() @IsString() @MaxLength(150) unitName?: string | null;
  @IsOptional() @IsBoolean() anonymous?: boolean;
  @IsOptional() @IsBoolean() requireJustification?: boolean;
  @IsOptional() @IsBoolean() requireAllTopics?: boolean;
  @IsOptional() @Matches(DAY, { message: 'Data de início inválida.' }) startsAt?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Prazo inválido.' }) endsAt?: string | null;
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => SurveyGroupDto) groups: SurveyGroupDto[];
}

export class PublicAnswerDto {
  /** Questionário por temas. */
  @IsOptional() @IsUUID('all') topicId?: string;
  /** Questionário importado (perguntas). */
  @IsOptional() @IsUUID('all') questionId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) impact?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(5) financial?: number | null;
  @IsOptional() @IsString() @MaxLength(1000) justification?: string | null;
}

export class PublicResponseDto {
  @IsUUID('all', { message: 'Escolha o seu público.' }) groupId: string;
  @IsOptional() @IsString() @MaxLength(150) unitName?: string | null;
  @IsOptional() @IsString() @MaxLength(150) respondentName?: string | null;
  @IsOptional() @IsString() @MaxLength(150) respondentContact?: string | null;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PublicAnswerDto) answers: PublicAnswerDto[];
  @IsOptional() @IsString() @MaxLength(2000) suggestions?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) newTopics?: string | null;
  /** Identificador aleatório do aparelho (guardado no navegador): barra o reenvio. */
  @IsString() @MinLength(16) @MaxLength(100) deviceId: string;
  /** Campo escondido (robôs preenchem): precisa vir vazio. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class SettingsDto {
  @IsArray() @ArrayMaxSize(10) bands: { from: number; label: string }[];
  @IsNumber() @Min(1) @Max(5) materialityLimit: number;
  @IsInt() @Min(1) @Max(1000) minValidAnswers: number;
  @IsOptional() @IsString() @MaxLength(5000) methodology?: string | null;
}

export class ConsultationDto {
  @IsOptional() @IsUUID('all') groupId?: string | null;
  @IsIn(Object.keys(CONSULTATION_METHODS), { message: 'Método inválido.' }) method: string;
  @IsString() @MinLength(3, { message: 'Informe o título.' }) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(3000) description?: string | null;
  @Matches(DAY, { message: 'Data inválida.' }) date: string;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) attachmentUrls?: string[];
}

export class ValidationDto {
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsString() @MinLength(3, { message: 'Informe o responsável.' }) @MaxLength(150) responsibleName: string;
  @IsOptional() @IsString() @MaxLength(150) responsibleRole?: string | null;
  @IsString() @MinLength(10, { message: 'Descreva a decisão da gestão (pelo menos 10 caracteres).' }) @MaxLength(5000) decision: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) approvedTopics?: string[];
}

export class ActionPlanDto {
  @IsOptional() @IsUUID('all') topicId?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsString() @MinLength(3, { message: 'Descreva a ação.' }) @MaxLength(2000) description: string;
  @IsOptional() @IsString() @MaxLength(1000) objective?: string | null;
  @IsOptional() @IsString() @MaxLength(500) goal?: string | null;
  @IsOptional() @IsString() @MaxLength(500) indicator?: string | null;
  @IsOptional() @IsString() @MaxLength(150) owner?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Prazo inválido.' }) dueDate?: string | null;
  @IsOptional() @IsIn(Object.keys(ACTION_STATUSES)) status?: string;
  @IsOptional() @IsIn(Object.keys(PRIORITIES)) priority?: string;
  @IsOptional() @IsString() @MaxLength(1000) opportunity?: string | null;
  @IsOptional() @IsString() @MaxLength(3000) evidence?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) evidenceUrls?: string[];
}

export class ActionPlanPatchDto {
  @IsOptional() @IsUUID('all') topicId?: string | null;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(1000) objective?: string | null;
  @IsOptional() @IsString() @MaxLength(500) goal?: string | null;
  @IsOptional() @IsString() @MaxLength(500) indicator?: string | null;
  @IsOptional() @IsString() @MaxLength(150) owner?: string | null;
  @IsOptional() @Matches(DAY) dueDate?: string | null;
  @IsOptional() @IsIn(Object.keys(ACTION_STATUSES)) status?: string;
  @IsOptional() @IsIn(Object.keys(PRIORITIES)) priority?: string;
  @IsOptional() @IsString() @MaxLength(1000) opportunity?: string | null;
  @IsOptional() @IsString() @MaxLength(3000) evidence?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) evidenceUrls?: string[];
}

export class FromPrioritiesDto {
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
}

export class QuestionOptionDto {
  @IsString() @MaxLength(2) value: string;
  @IsString() @MaxLength(60) label: string;
}

export class ImportSectionDto {
  @IsString() @MinLength(1) @MaxLength(60) key: string;
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(1000) focus?: string | null;
  @IsOptional() @IsUUID('all') groupId?: string | null;
  @IsBoolean() include: boolean;
}

export class ImportQuestionDto {
  @IsString() @MaxLength(60) externalId: string;
  @IsString() @MaxLength(60) sectionKey: string;
  @IsInt() @Min(0) @Max(100000) order: number;
  @IsString() @MaxLength(2000) text: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(30, { each: true }) topicCodes: string[];
  @IsArray() @ArrayMaxSize(2) @IsIn(DIMENSIONS as unknown as string[], { each: true }) dimensions: string[];
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => QuestionOptionDto) options: QuestionOptionDto[];
  @IsBoolean() required: boolean;
}

/** Questionário importado do CSV (já interpretado e conferido na prévia do portal). */
export class QuestionImportDto {
  /** Atualizar este questionário (reimportação) em vez de criar um novo. */
  @IsOptional() @IsUUID('all') surveyId?: string;
  /** Confirmação explícita para substituir as perguntas do questionário existente. */
  @IsOptional() @IsBoolean() confirmReplace?: boolean;
  @IsString() @MinLength(3, { message: 'Informe o nome do questionário.' }) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(3000) description?: string | null;
  @IsInt() @Min(2000) @Max(2100) referenceYear: number;
  @IsOptional() @IsString() @MaxLength(150) unitName?: string | null;
  @IsOptional() @IsBoolean() anonymous?: boolean;
  @IsOptional() @Matches(DAY, { message: 'Data de início inválida.' }) startsAt?: string | null;
  @IsOptional() @Matches(DAY, { message: 'Prazo inválido.' }) endsAt?: string | null;
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => ImportSectionDto) sections: ImportSectionDto[];
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ImportQuestionDto) questions: ImportQuestionDto[];
}

export class QuestionLinkDto {
  @IsArray() @ArrayMaxSize(30) @IsUUID('all', { each: true }) topicIds: string[];
  /** Vínculo conferido pela gestão: só então as notas da pergunta entram na média dos temas. */
  @IsBoolean() validated: boolean;
}

export class ValidateLinksDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) questionIds: string[];
}

/** Corrige só a data de uma evidência já registrada. */
export class EvidenceDateDto {
  @Matches(DAY, { message: 'Data inválida.' }) date: string;
}
