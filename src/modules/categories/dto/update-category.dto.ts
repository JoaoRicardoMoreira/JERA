import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const NAME_MESSAGE = 'Informe um nome de 1 a 80 caracteres.';

export class UpdateCategoryDto {
  @ApiProperty({ example: 'Alimentação', minLength: 1, maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString({ message: NAME_MESSAGE })
  @Length(1, 80, { message: NAME_MESSAGE })
  name: string;
}
