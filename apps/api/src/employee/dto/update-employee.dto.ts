import {
  ArrayMaxSize,
  IsIn,
  MaxLength,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { EmployeeTrainingDto } from './employee-training.dto';
import { CNH_CATEGORIES } from '../cnh';
import { AVATARS } from '../../common/avatars';

export class UpdateEmployeeDto {
  /** Contratos em que o funcionário trabalha. O motorista do app vê os veículos deles. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  unitIds?: string[];

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  matricula?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsDateString()
  admissionDate?: string | null;

  @IsOptional()
  @IsString()
  departmentName?: string | null;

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

  /** Emoji no lugar da foto de perfil. */
  @IsOptional()
  @IsIn([...AVATARS], { message: 'Escolha um dos emojis da lista.' })
  avatar?: string | null;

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

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
