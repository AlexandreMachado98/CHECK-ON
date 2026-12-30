import { Transform } from 'class-transformer';
import { CompanyCodeField } from '../company-code';
import { IsBoolean, IsEmail, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && !value.trim() ? null : typeof value === 'string' ? value.trim() : value);

export class UpdateCompanyDto {
  @Transform(trimmed)
  @IsOptional()
  @IsNotEmpty({ message: 'Informe o nome da empresa.' })
  @IsString()
  @MaxLength(120)
  name?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\D/g, '') || null : value))
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{14}$/, { message: 'O CNPJ precisa ter 14 dígitos.' })
  cnpj?: string | null;

  @Transform(emptyToNull)
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  address?: string | null;

  @Transform(emptyToNull)
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEmail({}, { message: 'Informe um e-mail de contato válido.' })
  contactEmail?: string | null;

  @Transform(emptyToNull)
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @IsOptional()
  @IsBoolean()
  autoBlockCriticalNc?: boolean;

  /** Função Escala: desligada, o app do motorista não mostra nada de escala. */
  @IsOptional()
  @IsBoolean()
  scheduleEnabled?: boolean;

  /** Bafômetro no início do turno (app e portal). */
  @IsOptional()
  @IsBoolean()
  breathEnabled?: boolean;

  /** Limite em mg/L; 0 = tolerância zero. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Limite do bafômetro inválido.' })
  @Min(0, { message: 'O limite do bafômetro não pode ser negativo.' })
  @Max(0.33, { message: 'O limite do bafômetro precisa ser menor que 0,34 mg/L.' })
  breathLimit?: number;

  @IsOptional()
  @IsInt({ message: 'Validade do teste inválida.' })
  @Min(1, { message: 'O teste precisa valer pelo menos 1 hora.' })
  @Max(24, { message: 'O teste vale no máximo 24 horas.' })
  breathValidHours?: number;

  /** Sem teste, o app não deixa iniciar a rota. */
  @IsOptional()
  @IsBoolean()
  breathBlockRoute?: boolean;

  /** Código usado no login por matrícula (aplicativo e portal). */
  @IsOptional()
  @CompanyCodeField()
  code?: string;
}
