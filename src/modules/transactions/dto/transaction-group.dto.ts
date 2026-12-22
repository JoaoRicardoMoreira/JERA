import { ApiProperty } from '@nestjs/swagger';

import { TransactionResponseDto } from './transaction-response.dto';

export class TransactionGroupDto {
  @ApiProperty({ description: 'Descricao normalizada, usada para agrupar.', example: 'mercado' })
  key: string;

  @ApiProperty({ example: 'Mercado' })
  name: string;

  @ApiProperty({ example: 3 })
  count: number;

  @ApiProperty({ example: '210.00' })
  total: string;

  @ApiProperty({ type: TransactionResponseDto, isArray: true })
  items: TransactionResponseDto[];
}
