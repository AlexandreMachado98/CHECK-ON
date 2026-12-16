import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class UpdateTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Versão do formulário do cliente (ex.: "Rev. 05"); vazio apaga. */
  @IsOptional()
  @IsString()
  @MaxLength(30, { message: 'A versão do formulário pode ter até 30 caracteres.' })
  formVersion?: string | null;

  /** Data da revisão do formulário (AAAA-MM-DD); vazio apaga. */
  @IsOptional()
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'Data da revisão inválida. Use AAAA-MM-DD.' })
  formUpdatedAt?: string | null;

  /** Pede o km do veículo no checklist do app. */
  @IsOptional()
  @IsBoolean()
  askOdometer?: boolean;

  /** Vale em todos os contratos. Falso: só nos contratos de unitIds. */
  @IsOptional()
  @IsBoolean()
  allUnits?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  unitIds?: string[];
}
