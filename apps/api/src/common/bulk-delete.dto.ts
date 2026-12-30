import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

/** Exclusão de vários registros de uma vez (ex.: dados de teste). */
export class BulkDeleteDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um registro.' })
  @ArrayMaxSize(500, { message: 'Exclua no máximo 500 de uma vez.' })
  @IsUUID('all', { each: true, message: 'Registro inválido.' })
  ids: string[];
}
