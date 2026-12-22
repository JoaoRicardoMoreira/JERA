import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { IsEnum } from 'class-validator';

import { UpdateCategoryDto } from './update-category.dto';

export class CreateCategoryDto extends UpdateCategoryDto {
  @ApiProperty({ enum: TransactionType, example: TransactionType.EXPENSE })
  @IsEnum(TransactionType)
  type: TransactionType;
}
