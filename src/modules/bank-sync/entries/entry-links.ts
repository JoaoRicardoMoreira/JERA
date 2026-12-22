import { Prisma, Transaction, TransactionType } from '@prisma/client';

import { saoPauloDay, saoPauloDayStart } from '../../../common/utils/sao-paulo-date.util';
import { MovementData } from '../pluggy/pluggy.mapper';
import { updateTogether } from '../update-together';
import { directionOf } from './match-existing';

type Tx = Prisma.TransactionClient;

export const NO_DESTINATION = {
  outcome: null,
  needsReview: false,
  reason: null,
  decidedByUser: false,
} as const;

type Dated = Pick<MovementData, 'occurredAt' | 'billDate'>;

/** Quando o movimento pesa no mês: no cartão, é a fatura, e não o dia da compra. */
export const countsOn = ({ occurredAt, billDate }: Dated): Date => billDate ?? occurredAt;

/** Lançamentos guardam o dia ao meio-dia UTC, venha ele do banco ou da pessoa. */
export const entryDate = (movement: Dated): Date =>
  new Date(`${saoPauloDay(countsOn(movement))}T12:00:00.000Z`);

const absolute = (amount: string) => new Prisma.Decimal(amount).abs();

/** Uma escrita por vez para cada pessoa: a busca e uma resposta na tela não se atropelam. */
export async function lockEntries(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-entries:${userId}`}, 0))`;
}

/** Desfaz o que o movimento causou. O que já existia antes dele continua existindo. */
export async function undoEntry(tx: Tx, movementId: string): Promise<void> {
  const { transactionId, createdEntry, payableId, executionId } =
    await tx.bankMovement.findUniqueOrThrow({
      where: { id: movementId },
      select: { transactionId: true, createdEntry: true, payableId: true, executionId: true },
    });

  await tx.bankMovement.update({
    where: { id: movementId },
    data: { transactionId: null, createdEntry: false, payableId: null, executionId: null },
  });

  if (payableId) {
    await tx.payable.update({
      where: { id: payableId },
      data: { status: 'PENDING', paidAt: null, transactionId: null },
    });
  }

  if (executionId) {
    await tx.recurrenceExecution.delete({ where: { id: executionId } });
  }

  if (transactionId && createdEntry) {
    await tx.transaction.updateMany({
      where: { id: transactionId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }
}

/** Leva aos lançamentos o que mudou no banco, menos os campos que a pessoa já alterou. */
export async function refreshEntries(
  tx: Tx,
  changed: { stored: MovementData & { id: string }; incoming: MovementData }[],
): Promise<void> {
  const rows = await tx.bankMovement.findMany({
    where: { id: { in: changed.map(({ stored }) => stored.id) }, createdEntry: true },
    select: { id: true, transaction: true },
  });
  const entries = new Map(rows.map(({ id, transaction }) => [id, transaction]));
  const updates: { id: string; data: Prisma.TransactionUpdateManyMutationInput }[] = [];

  for (const { stored, incoming } of changed) {
    const entry = entries.get(stored.id);

    if (!entry) {
      continue;
    }

    if (directionOf(stored.amount) !== directionOf(incoming.amount)) {
      await undoEntry(tx, stored.id);
      await tx.bankMovement.update({ where: { id: stored.id }, data: NO_DESTINATION });
      continue;
    }

    const data = changesOf(entry, stored, incoming);

    if (Object.keys(data).length) {
      updates.push({ id: entry.id, data });
    }
  }

  await updateTogether(updates, (ids, data) =>
    tx.transaction.updateMany({ where: { id: { in: ids } }, data }),
  );
}

function changesOf(
  entry: Transaction,
  before: MovementData,
  now: MovementData,
): Prisma.TransactionUpdateManyMutationInput {
  const data: Prisma.TransactionUpdateManyMutationInput = {};

  if (before.amount !== now.amount && entry.amount.equals(absolute(before.amount))) {
    data.amount = absolute(now.amount);
  }

  if (before.description !== now.description && entry.description === before.description) {
    data.description = now.description;
  }

  const [oldDate, newDate] = [entryDate(before), entryDate(now)];

  if (oldDate.getTime() !== newDate.getTime() && entry.occurredAt.getTime() === oldDate.getTime()) {
    data.occurredAt = newDate;
  }

  return data;
}

/**
 * Contas recorrentes cobradas no cartão que pesam no período pela fatura. A cobrança seguinte só cai
 * na próxima fatura, então a recorrência não deve ser prevista de novo no mesmo mês.
 */
export const chargedOnInvoice = (period: { gte: Date; lt: Date }): Prisma.PayableWhereInput => ({
  recurrenceId: { not: null },
  transaction: { deletedAt: null, occurredAt: period, bankMovement: { billDate: { not: null } } },
});

const DAY_MS = 24 * 60 * 60 * 1000;
const BILL_WINDOW_MS = 5 * DAY_MS;

/**
 * Lançamento que o banco já trouxe para uma conta ou receita que a pessoa está resolvendo à mão;
 * nulo quando não há, e quem chamou cria o seu. Precisa da trava de `lockEntries`.
 */
export async function claimImportedEntry(
  tx: Tx,
  userId: string,
  bill: {
    type: TransactionType;
    amount: Prisma.Decimal;
    date: Date;
    description: string | null;
    categoryId: string | null;
  },
): Promise<string | null> {
  const day = saoPauloDayStart(bill.date.toISOString().slice(0, 10)).getTime();
  const found = await tx.bankMovement.findMany({
    where: {
      createdEntry: true,
      payableId: null,
      executionId: null,
      // A conta é comparada com o dia da compra: no cartão, o lançamento fica na data da fatura.
      occurredAt: {
        gte: new Date(day - BILL_WINDOW_MS),
        lt: new Date(day + BILL_WINDOW_MS + DAY_MS),
      },
      transaction: {
        userId,
        type: bill.type,
        amount: bill.amount,
        deletedAt: null,
        payable: null,
        recurrenceExecution: null,
      },
    },
    select: {
      id: true,
      occurredAt: true,
      decidedByUser: true,
      transaction: { select: { id: true } },
    },
    orderBy: { id: 'asc' },
  });
  const distance = ({ occurredAt }: (typeof found)[number]) =>
    Math.abs(saoPauloDayStart(saoPauloDay(occurredAt)).getTime() - day);
  const [nearest] = found.sort((a, b) => distance(a) - distance(b));

  if (!nearest?.transaction) {
    return null;
  }

  if (!nearest.decidedByUser) {
    await tx.transaction.update({
      where: { id: nearest.transaction.id },
      data: {
        description: bill.description?.trim() || undefined,
        categoryId: bill.categoryId ?? undefined,
      },
    });
  }

  await tx.bankMovement.update({
    where: { id: nearest.id },
    // Passa a ser o pagamento que a pessoa registrou: desfazer o movimento não pode apagá-lo.
    data: { createdEntry: false, needsReview: false, decidedByUser: true, reason: 'LINKED' },
  });

  return nearest.transaction.id;
}

/** Quem corrige um lançamento importado já respondeu a dúvida sobre ele. */
export async function confirmEntry(tx: Tx, transactionId: string): Promise<void> {
  await tx.bankMovement.updateMany({
    where: { transactionId },
    data: { needsReview: false, decidedByUser: true },
  });
}

/** Excluir um lançamento que veio do banco vale como "não conta", para ele não voltar. */
export async function rejectEntry(tx: Tx, transactionId: string): Promise<void> {
  const movement = await tx.bankMovement.findUnique({
    where: { transactionId },
    select: { id: true },
  });

  if (movement) {
    await undoEntry(tx, movement.id);
    await tx.bankMovement.update({
      where: { id: movement.id },
      data: { outcome: 'IGNORED', needsReview: false, decidedByUser: true, reason: 'USER' },
    });
  }
}
