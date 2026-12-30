import { PlateField } from '../plate';
import { IsOptional, IsBoolean, IsString, IsNumber, IsIn, IsInt, Max, Min, IsDateString } from 'class-validator';

export class UpdateVehicleDto {
  @IsOptional()
  @IsString()
  @PlateField()
  plate?: string;

  @IsOptional()
  @IsString()
  fleetId?: string;

  @IsOptional()
  @IsString()
  prefix?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsNumber()
  year?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Correção manual do km atual (gestor/administrador); pode ser menor que o registrado, para corrigir um erro. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9_999_999)
  mileage?: number;

  /** Ajuste manual do gestor. Não é possível liberar com NC crítica ativa. */
  @IsOptional()
  @IsIn(['LIBERADO', 'ATENCAO', 'BLOQUEADO'])
  status?: string;

  /** Validade do CRLV/licenciamento, do seguro e do tacógrafo ("2027-03-10"; null apaga). */
  @IsOptional()
  @IsDateString({}, { message: 'Validade do CRLV inválida.' })
  crlvExpiresAt?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Validade do seguro inválida.' })
  insuranceExpiresAt?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Validade do tacógrafo inválida.' })
  tachographExpiresAt?: string | null;
}
