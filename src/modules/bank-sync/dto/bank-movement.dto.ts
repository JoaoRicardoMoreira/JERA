import { ApiProperty } from '@nestjs/swagger';

import { PaginatedResult } from '../../../common/interfaces/pagination.interface';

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

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'mercado exemplo',
    description: 'Nome que a resposta ensina para os proximos. Nulo quando nao ha o que ensinar.',
  })
  merchantKey: string | null;
}

export class BankPendingMovementDto extends BankMovementDto {
  @ApiProperty({ example: 'Conta corrente' })
  accountName: string;
}

/** Somas do mês inteiro, e não só da página. */
export interface BankMovementTotals {
  /** O que entrou. No cartão são os estornos: pagar uma fatura não diminui o total dela. */
  received: string;
  spent: string;
}

export type BankMovementPage = PaginatedResult<BankMovementDto> & { totals: BankMovementTotals };
