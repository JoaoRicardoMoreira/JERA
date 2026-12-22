import {
  PayableStatus,
  Prisma,
  RecurrenceFrequency,
  RecurrenceStatus,
  TransactionType,
} from '@prisma/client';

import { Candidate, Direction } from './match-existing';

type Tx = Prisma.TransactionClient;
export interface DateRange {
  gte: Date;
  lte: Date;
}

const toDirection = (type: TransactionType): Direction =>
  type === TransactionType.INCOME ? 'IN' : 'OUT';

/** O que já existe no Jera, com data no período, e ainda não foi ligado a um movimento do banco. */
export async function loadCandidates(
  tx: Tx,
  userId: string,
  range: DateRange,
): Promise<Candidate[]> {
  const [payables, recurrences, transactions] = await Promise.all([
    tx.payable.findMany({
      where: { userId, deletedAt: null, status: PayableStatus.PENDING, dueDate: range },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    }),
    loadRecurrences(tx, userId, range),
    tx.transaction.findMany({
      where: { userId, deletedAt: null, occurredAt: range, bankMovement: null },
      include: {
        payable: { select: { recurrenceId: true } },
        recurrenceExecution: { select: { recurrenceId: true } },
      },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  return [
    ...payables.map((payable) => ({
      kind: 'PAYABLE' as const,
      id: payable.id,
      direction: 'OUT' as const,
      amount: payable.amount.toFixed(2),
      date: payable.dueDate,
      recurrenceId: payable.recurrenceId,
      fromBill: true,
    })),
    ...recurrences,
    ...transactions.map((transaction) => {
      const bill = transaction.payable ?? transaction.recurrenceExecution;

      return {
        kind: 'TRANSACTION' as const,
        id: transaction.id,
        direction: toDirection(transaction.type),
        amount: transaction.amount.toFixed(2),
        date: transaction.occurredAt,
        recurrenceId: bill?.recurrenceId ?? null,
        fromBill: bill !== null,
      };
    }),
  ];
}

/** Um candidato por mês em que a recorrência vence e ainda não tem conta nem foi processada. */
async function loadRecurrences(tx: Tx, userId: string, range: DateRange): Promise<Candidate[]> {
  const recurrences = await tx.recurrence.findMany({
    where: {
      userId,
      deletedAt: null,
      status: RecurrenceStatus.ACTIVE,
      frequency: { in: [RecurrenceFrequency.MONTHLY, RecurrenceFrequency.YEARLY] },
    },
    include: {
      payables: { select: { competenceMonth: true, competenceYear: true } },
      executions: { select: { month: true, year: true } },
    },
    orderBy: { id: 'asc' },
  });

  return recurrences.flatMap((recurrence) => {
    const settled = new Set(
      recurrence.type === TransactionType.INCOME
        ? recurrence.executions.map(({ month, year }) => `${year}-${month}`)
        : recurrence.payables.map((item) => `${item.competenceYear}-${item.competenceMonth}`),
    );

    return monthsIn(range)
      .filter(({ year, month }) => !settled.has(`${year}-${month}`))
      .flatMap(({ year, month }) => dueDate(recurrence, year, month) ?? [])
      .filter((date) => date >= range.gte && date <= range.lte)
      .map((date) => ({
        kind: 'RECURRENCE' as const,
        id: recurrence.id,
        direction: toDirection(recurrence.type),
        amount: recurrence.amount.toFixed(2),
        date,
        recurrenceId: recurrence.id,
        fromBill: true,
      }));
  });
}

function monthsIn({ gte, lte }: DateRange): { year: number; month: number }[] {
  const months: { year: number; month: number }[] = [];
  const cursor = new Date(Date.UTC(gte.getUTCFullYear(), gte.getUTCMonth(), 1));

  while (cursor <= lte) {
    months.push({ year: cursor.getUTCFullYear(), month: cursor.getUTCMonth() + 1 });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
}

/** Vencimento no mês, com as mesmas regras de quando o mês é processado; nulo se não vence nele. */
function dueDate(
  recurrence: { frequency: RecurrenceFrequency; startDate: Date; endDate: Date | null },
  year: number,
  month: number,
): Date | null {
  const { startDate, endDate, frequency } = recurrence;
  const outside =
    startDate >= new Date(Date.UTC(year, month, 1)) ||
    (endDate !== null && endDate < new Date(Date.UTC(year, month - 1, 1))) ||
    (frequency === RecurrenceFrequency.YEARLY && startDate.getUTCMonth() !== month - 1);

  if (outside) {
    return null;
  }

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return new Date(Date.UTC(year, month - 1, Math.min(startDate.getUTCDate(), lastDay), 12));
}

const YEAR = 12;

/** Primeiro vencimento a partir de uma data; as semanais e diárias vencem já no começo. */
export function nextDueDate(
  recurrence: { frequency: RecurrenceFrequency; startDate: Date; endDate: Date | null },
  from: Date,
): Date {
  const base = recurrence.startDate > from ? recurrence.startDate : from;
  const { frequency } = recurrence;

  if (frequency === RecurrenceFrequency.WEEKLY || frequency === RecurrenceFrequency.DAILY) {
    return base;
  }

  for (let offset = 0; offset <= YEAR; offset += 1) {
    const month = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1));
    const due = dueDate(recurrence, month.getUTCFullYear(), month.getUTCMonth() + 1);

    if (due && due >= base) {
      return due;
    }
  }

  return base;
}
