import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { PaginationQueryDto } from '../../../shared/dto/pagination-query.dto';
import { TransactionType } from '../entities/transaction-type.enum';

/** Valor de `categoryId` que seleciona os lancamentos sem categoria. */
export const NO_CATEGORY = 'none';

/** Valor de `accountId` que seleciona os lancamentos feitos a mao. */
export const NO_ACCOUNT = 'manual';

export class TransactionQueryDto extends PaginationQueryDto {
  @ApiProperty({ example: 7, minimum: 1, maximum: 12 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @ApiProperty({ example: 2026, minimum: 2000, maximum: 2100 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @ApiPropertyOptional({ enum: TransactionType, example: TransactionType.EXPENSE })
  @IsOptional()
  @IsEnum(TransactionType)
  type?: TransactionType;

  @ApiPropertyOptional({
    description: 'Trecho da descricao; ignora maiusculas e acentos.',
    example: 'mercado',
    maxLength: 100,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description: 'UUID da categoria, ou `none` para lancamentos sem categoria.',
    example: '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67',
  })
  @ValidateIf(
    ({ categoryId }: TransactionQueryDto) => categoryId !== undefined && categoryId !== NO_CATEGORY,
  )
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({
    description: 'UUID da conta ou cartao conectado, ou `manual` para o que nao veio do banco.',
    example: '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67',
  })
  @ValidateIf(
    ({ accountId }: TransactionQueryDto) => accountId !== undefined && accountId !== NO_ACCOUNT,
  )
  @IsUUID()
  accountId?: string;
}
