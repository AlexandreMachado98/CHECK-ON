import { PlateField } from '../plate';
import { IsOptional, IsBoolean, IsString, IsNumber, IsIn, IsInt, Max, Min } from 'class-validator';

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
}
