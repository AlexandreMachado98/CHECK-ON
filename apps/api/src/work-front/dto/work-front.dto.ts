import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { MAX_FRONT_NAME } from '../work-front-rules';

export class CreateWorkFrontDto {
  /** Contrato da frente. */
  @IsUUID('all', { message: 'Escolha o contrato da frente de trabalho.' })
  unitId: string;

  @IsNotEmpty({ message: 'Informe o nome da frente de trabalho.' })
  @IsString()
  @MaxLength(MAX_FRONT_NAME * 2)
  name: string;
}

export class UpdateWorkFrontDto {
  @IsOptional()
  @IsNotEmpty({ message: 'Informe o nome da frente de trabalho.' })
  @IsString()
  @MaxLength(MAX_FRONT_NAME * 2)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
