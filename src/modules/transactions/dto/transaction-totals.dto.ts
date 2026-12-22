import { ApiProperty } from '@nestjs/swagger';

export class TransactionCategoryTotalDto {
  @ApiProperty({ example: '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67', format: 'uuid', nullable: true })
  categoryId: string | null;

  @ApiProperty({ example: 'Alimentacao', nullable: true })
  categoryName: string | null;

  @ApiProperty({ example: '312.40' })
  total: string;

  @ApiProperty({ example: 34 })
  count: number;
}

export class TransactionTotalsDto {
  @ApiProperty({ example: '1520.90' })
  total: string;

  @ApiProperty({ example: 141 })
  count: number;

  @ApiProperty({ type: TransactionCategoryTotalDto, isArray: true })
  categories: TransactionCategoryTotalDto[];
}
