import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { ReportQueryDto } from '../dashboard/report-period';
import { BREATH_REASONS, MAX_RESULT, type BreathDecision, type BreathReason } from './breath-rules';

const clean = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);

/** Registro do app: o resultado do teste ou, com `reason`, o motivo de não ter sido feito. */
export class BreathTestDto {
  @IsUUID('all', { message: 'Identificador do teste inválido.' })
  clientId: string;

  @ValidateIf((o: BreathTestDto) => !o.reason)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Informe o resultado em mg/L.' })
  @Min(0, { message: 'O resultado não pode ser negativo.' })
  @Max(MAX_RESULT, { message: 'Resultado alto demais. Confira o número (mg/L).' })
  resultMgL?: number;

  @ValidateIf((o: BreathTestDto) => !o.reason || !!o.deviceId)
  @IsUUID('all', { message: 'Escolha o aparelho usado.' })
  deviceId?: string;

  @Transform(clean)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  testNumber?: string;

  @IsOptional()
  @IsIn(Object.keys(BREATH_REASONS), { message: 'Escolha o motivo.' })
  reason?: BreathReason;

  @Transform(clean)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ValidateIf((o: BreathTestDto) => !o.reason)
  @IsString({ message: 'Envie a foto do visor ou do comprovante.' })
  photoKey?: string;

  @IsString({ message: 'Falta a assinatura do motorista.' })
  signatureKey: string;

  @IsDateString({}, { message: 'Data do teste inválida.' })
  testedAt: string;
}

export class BreathQueryDto extends ReportQueryDto {}

export class BreathDecisionDto {
  @IsIn(['LIBERADO', 'AFASTADO'], { message: 'Escolha liberar ou afastar.' })
  decision: BreathDecision;

  @Transform(clean)
  @IsString()
  @MinLength(5, { message: 'Escreva a justificativa (pelo menos 5 letras).' })
  @MaxLength(500)
  note: string;
}

export class BreathCorrectionDto {
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Informe o resultado em mg/L.' })
  @Min(0)
  @Max(MAX_RESULT, { message: 'Resultado alto demais. Confira o número (mg/L).' })
  resultMgL: number;

  @Transform(clean)
  @IsString()
  @MinLength(5, { message: 'Escreva o motivo da correção (pelo menos 5 letras).' })
  @MaxLength(500)
  note: string;
}

export class BreathDeviceDto {
  @Transform(clean)
  @IsString()
  @MinLength(2, { message: 'Informe a marca do aparelho.' })
  @MaxLength(60)
  brand: string;

  @Transform(clean)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  model?: string;

  @Transform(clean)
  @IsString()
  @MinLength(1, { message: 'Informe o número de série.' })
  @MaxLength(60)
  serialNumber: string;

  /** "AAAA-MM-DD"; vazio apaga. */
  @IsOptional()
  @ValidateIf((_, v) => !!v)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Validade da calibração inválida.' })
  @IsDateString({}, { message: 'Validade da calibração inválida.' })
  calibrationExpiresAt?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
