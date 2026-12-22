import { Prisma } from '@prisma/client';

import { PluggyAccount, PluggyTransaction } from './pluggy.types';

export interface AccountData {
  pluggyId: string;
  type: 'BANK' | 'CREDIT';
  name: string;
  balance: string;
  reservedBalance: string;
  creditLimit: string | null;
  availableLimit: string | null;
  dueDate: Date | null;
}

export interface MovementData {
  pluggyId: string;
  occurredAt: Date;
  description: string;
  /** Negativo quando o dinheiro sai, em conta e em cartão. */
  amount: string;
  status: 'PENDING' | 'POSTED';
  operationType: string | null;
  pluggyCategory: string | null;
  isOwnTransfer: boolean;
  installmentNumber: number | null;
  totalInstallments: number | null;
  purchasedAt: Date | null;
}

const OWN_TRANSFER_CATEGORY = 'Same person transfer';

export function toAccountData(account: PluggyAccount): AccountData {
  const reserved = (account.bankData?.reservedBalances ?? [])
    .flatMap((balance) => balance.availableAmounts ?? [])
    .reduce((total, { amount }) => total.plus(amount), new Prisma.Decimal(0));

  return {
    pluggyId: account.id,
    type: account.type,
    name: fit(account.marketingName || account.name, 120) ?? 'Conta',
    balance: money(account.balance),
    reservedBalance: money(reserved),
    creditLimit: optionalMoney(account.creditData?.creditLimit),
    availableLimit: optionalMoney(account.creditData?.availableCreditLimit),
    dueDate: optionalDate(account.creditData?.balanceDueDate),
  };
}

/** Compara documentos só aqui, em memória: o resultado não leva CPF, CNPJ nem `paymentData`. */
export function toMovementData(
  transaction: PluggyTransaction,
  account: PluggyAccount,
): MovementData {
  // O sinal da Pluggy se inverte entre conta e cartão; o tipo diz o mesmo nos dois.
  const value = new Prisma.Decimal(transaction.amountInAccountCurrency ?? transaction.amount).abs();
  const card = transaction.creditCardMetadata;
  const inInstallments = (card?.totalInstallments ?? 0) > 1;

  return {
    pluggyId: transaction.id,
    occurredAt: new Date(transaction.date),
    description: fit(transaction.description, 255) ?? 'Sem descrição',
    amount: money(transaction.type === 'DEBIT' ? value.negated() : value),
    status: transaction.status === 'PENDING' ? 'PENDING' : 'POSTED',
    operationType: fit(transaction.operationType, 60),
    pluggyCategory: fit(transaction.category, 80),
    isOwnTransfer: isOwnTransfer(transaction, account),
    installmentNumber: inInstallments ? (card?.installmentNumber ?? null) : null,
    totalInstallments: inInstallments ? (card?.totalInstallments ?? null) : null,
    purchasedAt: inInstallments ? optionalDate(card?.purchaseDate) : null,
  };
}

function isOwnTransfer(transaction: PluggyTransaction, account: PluggyAccount): boolean {
  if (transaction.category === OWN_TRANSFER_CATEGORY) {
    return true;
  }

  const { payer, receiver } = transaction.paymentData ?? {};
  const other = transaction.type === 'CREDIT' ? payer : receiver;
  const owner = digits(account.taxNumber);

  return owner !== '' && digits(other?.documentNumber?.value) === owner;
}

const digits = (value?: string | null) => (value ?? '').replace(/\D/g, '');
const money = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toFixed(2);
const optionalMoney = (value?: number | null) => (value == null ? null : money(value));
const optionalDate = (value?: string | null) => (value ? new Date(value) : null);
const fit = (value: string | null | undefined, max: number) =>
  Array.from(value?.trim() ?? '')
    .slice(0, max)
    .join('') || null;
