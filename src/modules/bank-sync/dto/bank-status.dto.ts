import { ApiProperty } from '@nestjs/swagger';

import { ConnectionErrorCode } from '../bank-sync.repository';

export const CONNECTION_ERROR_CODES: ConnectionErrorCode[] = [
  'NEEDS_AUTHORIZATION',
  'ITEM_NOT_FOUND',
  'UPDATING',
  'PARTIAL',
  'UNAVAILABLE',
];

export type BankKeysStatus = 'OK' | 'EXPIRING' | 'EXPIRED' | 'REJECTED';

export class BankAccountDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ enum: ['BANK', 'CREDIT'] })
  type: 'BANK' | 'CREDIT';

  @ApiProperty({ example: 'Conta corrente' })
  name: string;

  @ApiProperty({ example: '1500.00', description: 'No cartao, o valor em aberto.' })
  balance: string;

  @ApiProperty({ example: '300.00' })
  reservedBalance: string;

  @ApiProperty({ type: String, nullable: true, example: '5000.00' })
  creditLimit: string | null;

  @ApiProperty({ type: String, nullable: true, example: '3200.00' })
  availableLimit: string | null;

  @ApiProperty({ type: Date, nullable: true })
  dueDate: Date | null;

  @ApiProperty({ type: Date, nullable: true, description: 'Quando a Pluggy leu o banco.' })
  dataUpdatedAt: Date | null;

  @ApiProperty({
    enum: [...CONNECTION_ERROR_CODES, 'MISSING'],
    nullable: true,
    description: '`MISSING`: a conta nao veio na ultima busca completa do banco.',
  })
  problem: ConnectionErrorCode | 'MISSING' | null;
}

export class BankProblemDto {
  @ApiProperty({ enum: CONNECTION_ERROR_CODES })
  code: ConnectionErrorCode;

  @ApiProperty({ type: [String] })
  accountNames: string[];
}

export class BankEntriesStatusDto {
  @ApiProperty({ example: '2027-01-01', description: 'Movimentos a partir deste dia contam.' })
  startDate: string;

  @ApiProperty({ description: 'A pessoa ligou os lancamentos automaticos.' })
  active: boolean;

  @ApiProperty({ description: 'O extrato chegou, mas os lancamentos nao foram criados.' })
  failed: boolean;

  @ApiProperty({ example: 3 })
  pendingCount: number;

  @ApiProperty({ example: '120.00', description: 'Total que nao conta ate ter resposta.' })
  heldTotal: string;
}

export class BankStatusDto {
  @ApiProperty({ description: 'Ha uma busca em andamento.' })
  syncing: boolean;

  @ApiProperty({ description: 'Os dados passaram de 12 horas e vale buscar de novo.' })
  syncDue: boolean;

  @ApiProperty({ type: Date, nullable: true })
  lastSyncedAt: Date | null;

  @ApiProperty({ enum: ['OK', 'EXPIRING', 'EXPIRED', 'REJECTED'] })
  keys: BankKeysStatus;

  @ApiProperty({ type: String, nullable: true, example: '2027-06-20' })
  keysExpireOn: string | null;

  @ApiProperty({ type: [BankAccountDto] })
  accounts: BankAccountDto[];

  @ApiProperty({ type: [BankProblemDto] })
  problems: BankProblemDto[];

  @ApiProperty({ type: BankEntriesStatusDto })
  entries: BankEntriesStatusDto;
}

export class BankSyncStartedDto {
  @ApiProperty({ description: 'Falso quando ja havia uma busca em andamento.' })
  started: boolean;
}
