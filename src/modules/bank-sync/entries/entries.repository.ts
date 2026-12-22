import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PayableOrigin, PayableStatus, Prisma, TransactionType } from '@prisma/client';

import { PrismaService } from '../../../database/prisma.service';
import { updateTogether } from '../update-together';
import { loadCandidates } from './entry-candidates';
import { lockActiveCategories, resolveCategories } from './entry-categories';
import { countsOn, entryDate, lockEntries, undoEntry } from './entry-links';
import { Candidate, directionOf } from './match-existing';
import { EntryMovement, isMisfiled, LearnedRule, planEntries, Verdict } from './plan-entries';

type Tx = Prisma.TransactionClient;

export interface EntriesSummary {
  counted: number;
  linked: number;
  ignored: number;
  review: number;
}

export const ENTRIES_TIMEOUT_MS = 60_000;
const CANDIDATE_MARGIN_MS = 6 * 24 * 60 * 60 * 1000;

@Injectable()
export class EntriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Dá destino aos movimentos novos ou pendentes. Nulo quando a importação está desligada. */
  apply(userId: string): Promise<EntriesSummary | null> {
    return this.prisma.$transaction(
      async (tx) => {
        await lockEntries(tx, userId);
        return applyEntries(tx, userId);
      },
      { timeout: ENTRIES_TIMEOUT_MS },
    );
  }
}

/** Precisa da trava de `lockEntries`. */
export async function applyEntries(tx: Tx, userId: string): Promise<EntriesSummary | null> {
  const sync = await tx.bankSync.findUnique({ where: { userId }, select: { entriesFrom: true } });

  if (!sync?.entriesFrom) {
    return null;
  }

  const from = sync.entriesFrom;
  const movements = await loadMovements(tx, userId);
  const dates = movements
    .filter(
      (movement) =>
        countsOn(movement) >= from &&
        !movement.decidedByUser &&
        (movement.outcome === null || movement.needsReview || isMisfiled(movement)),
    )
    .map((movement) => movement.occurredAt.getTime());
  const verdicts = dates.length
    ? planEntries({
        movements,
        from,
        candidates: await loadCandidates(tx, userId, {
          gte: new Date(dates.reduce((a, b) => Math.min(a, b)) - CANDIDATE_MARGIN_MS),
          lte: new Date(dates.reduce((a, b) => Math.max(a, b)) + CANDIDATE_MARGIN_MS),
        }),
        rules: await loadRules(tx, userId),
      })
    : [];

  await saveVerdicts(tx, userId, movements, verdicts);

  const count = (test: (verdict: Verdict) => boolean) => verdicts.filter(test).length;

  return {
    counted: count(({ outcome }) => outcome === 'COUNTED'),
    linked: count(({ link }) => link !== undefined),
    ignored: count(({ outcome }) => outcome === 'IGNORED'),
    review: count(({ needsReview }) => needsReview),
  };
}

async function loadMovements(tx: Tx, userId: string): Promise<EntryMovement[]> {
  const rows = await tx.bankMovement.findMany({
    where: { removedAt: null, account: { connection: { userId } } },
    include: {
      account: { select: { type: true } },
      transaction: { select: { payable: { select: { id: true } } } },
    },
  });

  return rows.map(({ account, transaction, ...row }) => ({
    ...row,
    amount: row.amount.toFixed(2),
    accountType: account.type,
    linked:
      transaction !== null &&
      (!row.createdEntry || row.executionId !== null || transaction.payable !== null),
  }));
}

async function loadRules(tx: Tx, userId: string): Promise<LearnedRule[]> {
  const rules = await tx.bankRule.findMany({
    where: { userId },
    include: { category: { select: { deletedAt: true } } },
  });

  return rules.map(({ category, ...rule }) => ({
    ...rule,
    categoryId: category && !category.deletedAt ? rule.categoryId : null,
  }));
}

async function saveVerdicts(
  tx: Tx,
  userId: string,
  movements: EntryMovement[],
  verdicts: Verdict[],
): Promise<void> {
  const byId = new Map(movements.map((movement) => [movement.id, movement]));
  const counted = verdicts.filter(({ outcome }) => outcome === 'COUNTED');
  const suggested = await resolveCategories(
    tx,
    userId,
    counted.flatMap(({ categoryKey }) => categoryKey ?? []),
  );
  const categoryOf = ({ categoryId, categoryKey }: Verdict) =>
    categoryId ?? (categoryKey && suggested.get(categoryKey)) ?? null;
  const active = await lockActiveCategories(tx, [
    ...new Set(counted.flatMap((verdict) => categoryOf(verdict) ?? [])),
  ]);

  const entries: (Prisma.TransactionCreateManyInput & { id: string; movementId: string })[] = [];

  for (const verdict of verdicts) {
    const movement = byId.get(verdict.movementId);

    if (!movement) {
      continue;
    }

    if (movement.outcome !== null) {
      await undoEntry(tx, movement.id);
    }

    if (verdict.link) {
      await tx.bankMovement.update({
        where: { id: movement.id },
        data: await createEntry(tx, userId, movement, { link: verdict.link, categoryId: null }),
      });
    } else if (verdict.outcome === 'COUNTED') {
      const categoryId = categoryOf(verdict);
      entries.push({
        ...entryData(userId, movement),
        id: randomUUID(),
        categoryId: categoryId && active.has(categoryId) ? categoryId : null,
        movementId: movement.id,
      });
    }
  }

  await createEntries(tx, entries);
  await updateTogether(
    verdicts.map(({ movementId, outcome, needsReview, reason }) => ({
      id: movementId,
      data: { outcome, needsReview, reason },
    })),
    (ids, data) => tx.bankMovement.updateMany({ where: { id: { in: ids } }, data }),
  );
}

/** Cria todos de uma vez: uma ida ao banco por lançamento estouraria o tempo da transação. */
async function createEntries(
  tx: Tx,
  entries: (Prisma.TransactionCreateManyInput & { id: string; movementId: string })[],
): Promise<void> {
  if (!entries.length) {
    return;
  }

  await tx.transaction.createMany({ data: entries.map(({ movementId: _, ...entry }) => entry) });
  await tx.$executeRaw`
    UPDATE bank_movements
    SET transaction_id = created.transaction_id, created_entry = true
    FROM unnest(
      ${entries.map(({ movementId }) => movementId)}::uuid[],
      ${entries.map(({ id }) => id)}::uuid[]
    ) AS created (movement_id, transaction_id)
    WHERE bank_movements.id = created.movement_id`;
}

const entryData = (
  userId: string,
  movement: Pick<EntryMovement, 'amount' | 'description' | 'occurredAt' | 'billDate'>,
) => ({
  userId,
  type: directionOf(movement.amount) === 'IN' ? TransactionType.INCOME : TransactionType.EXPENSE,
  amount: new Prisma.Decimal(movement.amount).abs(),
  occurredAt: entryDate(movement),
  description: movement.description,
});

/** Cria o lançamento, ou liga ao que já existe. Devolve o que o movimento precisa lembrar. */
export async function createEntry(
  tx: Tx,
  userId: string,
  movement: Pick<EntryMovement, 'amount' | 'description' | 'occurredAt' | 'billDate'>,
  { link, categoryId }: { link?: Candidate; categoryId: string | null },
): Promise<Prisma.BankMovementUncheckedUpdateInput> {
  if (link?.kind === 'TRANSACTION') {
    return { transactionId: link.id, createdEntry: false };
  }

  const bill = link && (await findBill(tx, link));
  const { id: transactionId } = await tx.transaction.create({
    data: {
      ...entryData(userId, movement),
      description: bill?.description?.trim() || movement.description,
      categoryId: bill ? bill.categoryId : categoryId,
    },
    select: { id: true },
  });
  const created = { transactionId, createdEntry: true };

  if (!link || !bill) {
    return created;
  }

  const paid = { status: PayableStatus.PAID, paidAt: movement.occurredAt, transactionId };

  if (link.kind === 'PAYABLE') {
    await tx.payable.update({ where: { id: link.id }, data: paid });
    return { ...created, payableId: link.id };
  }

  const [month, year] = [link.date.getUTCMonth() + 1, link.date.getUTCFullYear()];

  if (link.direction === 'IN') {
    const execution = await tx.recurrenceExecution.create({
      data: { userId, recurrenceId: link.id, month, year, transactionId },
      select: { id: true },
    });
    return { ...created, executionId: execution.id };
  }

  const payable = await tx.payable.create({
    data: {
      userId,
      recurrenceId: link.id,
      categoryId: bill.categoryId,
      description: bill.description?.trim() || 'Despesa recorrente',
      amount: bill.amount,
      competenceMonth: month,
      competenceYear: year,
      dueDate: link.date,
      origin: PayableOrigin.RECURRENCE,
      ...paid,
    },
    select: { id: true },
  });

  return { ...created, payableId: payable.id };
}

async function findBill(tx: Tx, { kind, id }: Candidate) {
  const select = {
    description: true,
    amount: true,
    categoryId: true,
    category: { select: { deletedAt: true } },
  } as const;
  const bill =
    kind === 'PAYABLE'
      ? await tx.payable.findUniqueOrThrow({ where: { id }, select })
      : await tx.recurrence.findUniqueOrThrow({ where: { id }, select });

  return { ...bill, categoryId: bill.category?.deletedAt ? null : bill.categoryId };
}
