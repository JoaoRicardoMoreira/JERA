import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateInvestmentConfigDto {
  @ApiProperty({ description: 'Soma os aportes digitados aos investimentos do banco.' })
  @IsBoolean()
  includeManual: boolean;
}
