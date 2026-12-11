import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';

/** Correção do km do veículo pelo gestor (ex.: km digitado com um zero a mais no app). */
export class CorrectMileageDto {
  @IsInt({ message: 'Informe o km (número inteiro).' })
  @Min(0)
  @Max(9_999_999)
  km: number;

  @IsString()
  @MaxLength(300)
  note: string;
}
