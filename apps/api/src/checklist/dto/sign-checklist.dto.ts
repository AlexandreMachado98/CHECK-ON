import { IsBoolean, IsString, MaxLength, MinLength } from 'class-validator';

/** Assinatura eletrônica avançada da conferência: senha da conta e aceite da declaração. */
export class SignChecklistDto {
  @IsString()
  @MinLength(1, { message: 'Digite a senha da sua conta para assinar.' })
  @MaxLength(200)
  password!: string;

  @IsBoolean({ message: 'Marque a declaração de que conferiu a inspeção para assinar.' })
  accept!: boolean;
}

/** Exclusão de uma assinatura da conferência: senha da conta e o motivo. */
export class RevokeSignatureDto {
  @IsString()
  @MinLength(1, { message: 'Digite a senha da sua conta para excluir.' })
  @MaxLength(200)
  password!: string;

  @IsString()
  @MinLength(5, { message: 'Escreva o motivo da exclusão (pelo menos 5 caracteres).' })
  @MaxLength(300, { message: 'O motivo pode ter até 300 caracteres.' })
  reason!: string;
}
