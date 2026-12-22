import { Prisma } from '@prisma/client';

import { PluggyAccount, PluggyParty, PluggyTransaction } from './pluggy.types';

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
  /** Pix ou transferência com outra pessoa física, e não com uma empresa. */
  isPersonTransfer: boolean;
  installmentNumber: number | null;
  totalInstallments: number | null;
  purchasedAt: Date | null;
  /** Vencimento da fatura em que o movimento do cartão entra; nulo quando o banco não informa. */
  billDate: Date | null;
}

const OWN_TRANSFER_CATEGORY = 'Same person transfer';
const TRANSFER_OPERATIONS = ['PIX', 'TED', 'DOC'];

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
  const ownTransfer = isOwnTransfer(transaction, account);

  return {
    pluggyId: transaction.id,
    occurredAt: new Date(transaction.date),
    description: fit(transaction.description, 255) ?? 'Sem descrição',
    amount: money(transaction.type === 'DEBIT' ? value.negated() : value),
    status: transaction.status === 'PENDING' ? 'PENDING' : 'POSTED',
    operationType: fit(transaction.operationType, 60),
    pluggyCategory: fit(transaction.category, 80),
    isOwnTransfer: ownTransfer,
    isPersonTransfer: !ownTransfer && isPersonTransfer(transaction),
    installmentNumber: inInstallments ? (card?.installmentNumber ?? null) : null,
    totalInstallments: inInstallments ? (card?.totalInstallments ?? null) : null,
    purchasedAt: inInstallments ? optionalDate(card?.purchaseDate) : null,
    billDate: account.type === 'CREDIT' ? billDate(card?.billForecastDate, account) : null,
  };
}

function isOwnTransfer(transaction: PluggyTransaction, account: PluggyAccount): boolean {
  if (transaction.category === OWN_TRANSFER_CATEGORY) {
    return true;
  }

  const owner = digits(account.taxNumber);

  return owner !== '' && digits(otherParty(transaction)?.documentNumber?.value) === owner;
}

/** Sem documento, uma transferência é tratada como de pessoa: na dúvida, melhor perguntar. */
function isPersonTransfer(transaction: PluggyTransaction): boolean {
  const type = otherParty(transaction)?.documentNumber?.type;

  return type ? type === 'CPF' : TRANSFER_OPERATIONS.includes(transaction.operationType ?? '');
}

function otherParty({ type, paymentData }: PluggyTransaction): PluggyParty | null | undefined {
  return type === 'CREDIT' ? paymentData?.payer : paymentData?.receiver;
}

/** Dia do vencimento atual no mês previsto; o que decide é o mês, então o dia pode ser aproximado. */
function billDate(forecast: string | null | undefined, account: PluggyAccount): Date | null {
  const [, year, month] = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(forecast ?? '') ?? [];

  if (!year) {
    return null;
  }

  const dueDay = optionalDate(account.creditData?.balanceDueDate)?.getUTCDate() ?? 1;
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();

  return new Date(Date.UTC(Number(year), Number(month) - 1, Math.min(dueDay, lastDay), 12));
}

const digits = (value?: string | null) => (value ?? '').replace(/\D/g, '');
const money = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toFixed(2);
const optionalMoney = (value?: number | null) => (value == null ? null : money(value));
const optionalDate = (value?: string | null) => (value ? new Date(value) : null);
const fit = (value: string | null | undefined, max: number) =>
  Array.from(value?.trim() ?? '')
    .slice(0, max)
    .join('') || null;
