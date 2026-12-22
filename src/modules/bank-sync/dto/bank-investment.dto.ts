import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';

export class LinkBankInvestmentDto {
  @ApiProperty({
    format: 'uuid',
    nullable: true,
    description: 'Meta que passa a seguir o saldo; nulo para contar em Investimentos.',
  })
  @ValidateIf(({ financialGoalId }: LinkBankInvestmentDto) => financialGoalId !== null)
  @IsUUID()
  financialGoalId: string | null;
}
