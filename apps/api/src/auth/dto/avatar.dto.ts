import { IsIn, IsOptional } from 'class-validator';
import { AVATARS } from '../../common/avatars';

export class AvatarDto {
  /** Emoji da lista; vazio (null) volta para as iniciais. */
  @IsOptional()
  @IsIn([...AVATARS], { message: 'Escolha um dos emojis da lista.' })
  avatar?: string | null;
}
