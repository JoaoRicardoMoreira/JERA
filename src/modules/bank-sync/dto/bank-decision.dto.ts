import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator';

import { BANK_BILL_KINDS, BankBillKind } from './bank-activation.dto';

export type BankDecisionAction = 'COUNT' | 'IGNORE' | 'LINK';
const ACTIONS: BankDecisionAction[] = ['COUNT', 'IGNORE', 'LINK'];

export class BankDecisionDto {
  @ApiProperty({ enum: ACTIONS })
  @IsIn(ACTIONS)
  action: BankDecisionAction;

  @ApiPropertyOptional({ description: 'Com `COUNT`; sem ela, usa a sugerida.' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ enum: BANK_BILL_KINDS, description: 'Obrigatorio com `LINK`.' })
  @ValidateIf(({ action }: BankDecisionDto) => action === 'LINK')
  @IsIn(BANK_BILL_KINDS)
  billKind?: BankBillKind;

  @ApiPropertyOptional({ description: 'Obrigatorio com `LINK`.' })
  @ValidateIf(({ action }: BankDecisionDto) => action === 'LINK')
  @IsUUID()
  billId?: string;

  @ApiPropertyOptional({ description: 'Nao vale para os proximos movimentos iguais.' })
  @IsOptional()
  @IsBoolean()
  onlyOnce?: boolean;
}
