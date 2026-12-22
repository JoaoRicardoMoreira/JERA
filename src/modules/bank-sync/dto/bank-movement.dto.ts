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
}
