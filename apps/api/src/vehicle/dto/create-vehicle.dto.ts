import { PlateField } from '../plate';
import { IsNotEmpty, IsOptional, IsBoolean, IsString, IsNumber, IsDateString } from 'class-validator';

export class CreateVehicleDto {
  @IsNotEmpty()
  @IsString()
  @PlateField()
  plate: string;

  @IsNotEmpty()
  @IsString()
  fleetId: string;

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
