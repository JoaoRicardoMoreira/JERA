import { ApiProperty } from '@nestjs/swagger';

export class BankMovementDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  occurredAt: Date;

  @ApiProperty({ example: 'Padaria Exemplo' })
  description: string;

  @ApiProperty({ example: '-25.90', description: 'Negativo quando o dinheiro sai.' })
  amount: string;

  @ApiProperty({ enum: ['PENDING', 'POSTED'] })
  status: 'PENDING' | 'POSTED';

  @ApiProperty({ type: Number, nullable: true, example: 3 })
  installmentNumber: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 10 })
  totalInstallments: number | null;

  @ApiProperty({
    enum: ['COUNTED', 'HELD', 'IGNORED'],
    nullable: true,
    description: 'Conta nos totais, espera resposta ou nao conta. Nulo: ainda nao avaliado.',
  })
  outcome: 'COUNTED' | 'HELD' | 'IGNORED' | null;

  @ApiProperty({ description: 'Espera uma resposta da pessoa.' })
  needsReview: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'PURCHASE' })
  reason: string | null;

  @ApiProperty({ type: String, nullable: true })
  transactionId: string | null;

  @ApiProperty({ type: String, nullable: true })
  categoryId: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Mercado' })
  categoryName: string | null;

  @ApiProperty({ description: 'Ligado a uma conta, recorrencia ou lancamento que ja existia.' })
  linked: boolean;

  @ApiProperty({ description: 'A resposta pode valer para os proximos do mesmo estabelecimento.' })
  canLearn: boolean;
}

export class BankPendingMovementDto extends BankMovementDto {
  @ApiProperty({ example: 'Conta corrente' })
  accountName: string;
}
