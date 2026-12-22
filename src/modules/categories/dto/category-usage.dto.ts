import { ApiProperty } from '@nestjs/swagger';

import { CategoryUsage } from '../interfaces/category-repository.interface';

export class CategoryUsageDto implements CategoryUsage {
  @ApiProperty({ example: 34 })
  transactions: number;

  @ApiProperty({ example: 1 })
  recurrences: number;

  @ApiProperty({ example: 2 })
  payables: number;

  @ApiProperty({ example: 1 })
  budgets: number;
}
