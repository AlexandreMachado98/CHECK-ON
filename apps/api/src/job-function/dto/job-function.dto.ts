import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MAX_FUNCTION_NAME } from '../job-function-rules';

export class JobFunctionDto {
  @IsNotEmpty({ message: 'Informe o nome da função.' })
  @IsString()
  @MaxLength(MAX_FUNCTION_NAME * 2)
  name: string;
}
