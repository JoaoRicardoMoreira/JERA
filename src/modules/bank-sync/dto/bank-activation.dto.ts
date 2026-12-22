import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';

export type BankBillKind = 'PAYABLE' | 'RECURRENCE';
export const BANK_BILL_KINDS: BankBillKind[] = ['PAYABLE', 'RECURRENCE'];

export class BankBillDto {
  @ApiProperty({ enum: BANK_BILL_KINDS })
  kind: BankBillKind;

  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'Internet' })
  description: string;

  @ApiProperty({ example: '99.90' })
  amount: string;

  @ApiProperty()
  dueDate: Date;
}

export class BankInvoiceCandidateDto extends BankBillDto {
  @ApiProperty({ description: 'O nome sugere que e a fatura de um cartao.' })
  looksLikeInvoice: boolean;

  @ApiProperty({ description: 'Ja foi paga no Jera; marcar tira tambem o lancamento dela.' })
  paid: boolean;
}

export class BankActivationDto {
  @ApiProperty({ example: '2027-01-01' })
  startDate: string;

  @ApiProperty({ type: [BankInvoiceCandidateDto] })
  bills: BankInvoiceCandidateDto[];
}

/** O que a pessoa marcou como fatura de cartao, e deixa de contar. */
export class ActivateBankEntriesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  recurrenceIds: string[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  payableIds: string[];
}
