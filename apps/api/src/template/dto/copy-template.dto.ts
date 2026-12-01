import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Copiar um modelo (para outro contrato): cria um modelo novo e independente. */
export class CopyTemplateDto {
  /** Nome da cópia. Sem nome: "<nome do original> (cópia)". */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  /** A cópia vale em todos os contratos (só o administrador). */
  @IsOptional()
  @IsBoolean()
  allUnits?: boolean;

  /** Contratos em que a cópia vale. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  unitIds?: string[];
}
