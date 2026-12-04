import {
  ArrayMaxSize,
  IsIn,
  MaxLength,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { EmployeeTrainingDto } from './employee-training.dto';
import { CNH_CATEGORIES } from '../cnh';

export class CreateEmployeeDto {
  /** Contratos em que o funcionário trabalha. O motorista do app vê os veículos deles. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  unitIds?: string[];

  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  matricula?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsDateString()
  admissionDate?: string;

  @IsOptional()
  @IsString()
  departmentName?: string;

  @IsOptional()
  @IsUUID()
  supervisorId?: string | null;

  @IsOptional()
  @IsDateString()
  companyIntegrationDate?: string | null;

  @IsOptional()
  @IsDateString()
  companyIntegrationExpiresAt?: string | null;

  @IsOptional()
  @IsDateString()
  clientIntegrationDate?: string | null;

  @IsOptional()
  @IsDateString()
  clientIntegrationExpiresAt?: string | null;

  /** CNH: número (só dígitos), categoria e validade. */
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Número da CNH muito longo.' })
  cnhNumber?: string | null;

  @IsOptional()
  @IsIn(CNH_CATEGORIES, { message: 'Categoria da CNH inválida.' })
  cnhCategory?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Validade da CNH inválida.' })
  cnhExpiresAt?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EmployeeTrainingDto)
  trainings?: EmployeeTrainingDto[];
}
