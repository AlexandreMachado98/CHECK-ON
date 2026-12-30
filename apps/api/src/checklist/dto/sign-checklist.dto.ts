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
