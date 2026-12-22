import { ApiProperty } from '@nestjs/swagger';

export class BankCommitmentMonthDto {
  @ApiProperty({ example: 2 })
  month: number;

  @ApiProperty({ example: 2027 })
  year: number;

  @ApiProperty({ example: '619.00' })
  total: string;
}

export class BankCommitmentsDto {
  @ApiProperty({ type: [BankCommitmentMonthDto], description: 'Os proximos 6 meses.' })
  months: BankCommitmentMonthDto[];

  @ApiProperty({ example: '2652.21', description: 'Todas as parcelas que ainda vao vencer.' })
  remainingTotal: string;
}
