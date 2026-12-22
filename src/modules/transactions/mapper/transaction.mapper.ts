import {
  BankMovement,
  Prisma,
  Transaction,
  TransactionType as PrismaTransactionType,
} from '@prisma/client';

import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { TransactionBankInfo, TransactionEntity } from '../entities/transaction.entity';
import { TransactionType } from '../entities/transaction-type.enum';

type BankSource = Pick<
  BankMovement,
  | 'accountId'
  | 'occurredAt'
  | 'billDate'
  | 'purchasedAt'
  | 'installmentNumber'
  | 'totalInstallments'
>;

type PrismaTransaction = Pick<
  Transaction,
  | 'id'
  | 'userId'
  | 'categoryId'
  | 'amount'
  | 'type'
  | 'description'
  | 'occurredAt'
  | 'createdAt'
  | 'updatedAt'
  | 'deletedAt'
> & {
  category?: {
    name: string;
  } | null;
  bankMovement?: BankSource | null;
};

export class TransactionMapper {
  static toPrismaType(type: TransactionType): PrismaTransactionType {
    return type as PrismaTransactionType;
  }

  static toDomainType(type: PrismaTransactionType): TransactionType {
    return type as TransactionType;
  }

  static toEntity(transaction: PrismaTransaction): TransactionEntity {
    return new TransactionEntity(
      transaction.id,
      transaction.userId,
      transaction.categoryId,
      new Prisma.Decimal(transaction.amount).toFixed(2),
      TransactionMapper.toDomainType(transaction.type),
      transaction.description,
      transaction.occurredAt,
      transaction.createdAt,
      transaction.updatedAt,
      transaction.deletedAt,
      transaction.category?.name ?? null,
      transaction.bankMovement ? toBankInfo(transaction.bankMovement) : null,
    );
  }

  static toResponse(transaction: TransactionEntity): TransactionResponseDto {
    return {
      id: transaction.id,
      amount: transaction.amount,
      type: transaction.type,
      categoryId: transaction.categoryId,
      categoryName: transaction.categoryName ?? null,
      description: transaction.description,
      occurredAt: transaction.occurredAt.toISOString(),
      bankAccountId: transaction.bank?.accountId ?? null,
      installmentNumber: transaction.bank?.installmentNumber ?? null,
      totalInstallments: transaction.bank?.totalInstallments ?? null,
      purchasedAt: transaction.bank?.purchasedAt?.toISOString() ?? null,
      createdAt: transaction.createdAt.toISOString(),
      updatedAt: transaction.updatedAt.toISOString(),
    };
  }
}

const toBankInfo = (source: BankSource): TransactionBankInfo => ({
  accountId: source.accountId,
  installmentNumber: source.installmentNumber,
  totalInstallments: source.totalInstallments,
  purchasedAt: source.billDate && (source.purchasedAt ?? source.occurredAt),
});
