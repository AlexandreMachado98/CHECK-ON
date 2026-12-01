import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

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
