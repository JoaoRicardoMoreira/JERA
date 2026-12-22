import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BankMovement, Prisma, TransactionType } from '@prisma/client';

import { PrismaService } from '../../../database/prisma.service';
import { BankSyncSettings } from '../bank-sync.settings';
import { BankBillDto } from '../dto/bank-activation.dto';
import { BankDecisionDto } from '../dto/bank-decision.dto';
import { suggestCategory } from './category-map';
import { applyEntries, createEntry, ENTRIES_TIMEOUT_MS } from './entries.repository';
import { loadCandidates } from './entry-candidates';
import { lockActiveCategories, resolveCategories } from './entry-categories';
import { countsOn, lockEntries, undoEntry } from './entry-links';
import { Candidate, directionOf } from './match-existing';
import { merchantKey } from './merchant-key';

type Tx = Prisma.TransactionClient;
type Owner = Pick<BankSyncSettings, 'userId' | 'itemIds'>;

const BILL_RANGE_MS = 45 * 24 * 60 * 60 * 1000;

@Injectable()
export class DecisionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Contas e recorrências próximas que podem ser este movimento, as de valor mais parecido antes. */
  async findBills(owner: Owner, movementId: string): Promise<BankBillDto[]> {
    return this.prisma.$transaction(async (tx) => {
      const movement = await findMovement(tx, owner, movementId);
      const bills = await loadBills(tx, owner.userId, movement);
      const idsOf = (kind: Candidate['kind']) => ({
        where: { id: { in: bills.filter((bill) => bill.kind === kind).map(({ id }) => id) } },
        select: { id: true, description: true },
      });
      const rows = [
        ...(await tx.payable.findMany(idsOf('PAYABLE'))),
        ...(await tx.recurrence.findMany(idsOf('RECURRENCE'))),
      ];
      const descriptions = new Map(rows.map((row) => [row.id, row.description?.trim()]));
      const difference = ({ amount }: Candidate) => movement.amount.abs().minus(amount).abs();

      return bills
        .sort(
          (a, b) =>
            difference(a).comparedTo(difference(b)) ||
            distance(a, movement) - distance(b, movement),
        )
        .map(({ kind, id, amount, date }) => ({
          kind: kind as BankBillDto['kind'],
          id,
          description: descriptions.get(id) || 'Recorrência sem nome',
          amount,
          dueDate: date,
        }));
    });
  }

  /** Aplica a resposta da pessoa, aprende com ela e reavalia o que mais estava pendente. */
  async decide(owner: Owner, movementId: string, dto: BankDecisionDto): Promise<void> {
    const { userId } = owner;

    await this.prisma.$transaction(
      async (tx) => {
        await lockEntries(tx, userId);
        const movement = await findMovement(tx, owner, movementId);
        const sync = await tx.bankSync.findUnique({ where: { userId } });

        if (!sync?.entriesFrom || countsOn(movement) < sync.entriesFrom) {
          throw new BadRequestException({
            code: 'BANK_MOVEMENT_BEFORE_START',
            message: 'Este movimento é anterior aos lançamentos automáticos.',
          });
        }

        const applied =
          dto.action === 'IGNORE'
            ? await ignore(tx, movement)
            : dto.action === 'LINK'
              ? await link(tx, userId, movement, dto)
              : await count(tx, userId, movement, dto.categoryId);

        await tx.bankMovement.update({
          where: { id: movement.id },
          data: {
            ...applied.data,
            outcome: dto.action === 'IGNORE' ? 'IGNORED' : 'COUNTED',
            needsReview: false,
            decidedByUser: true,
            reason: 'USER',
          },
        });

        const key = merchantKey(movement.description);

        if (!dto.onlyOnce && key && applied.learned) {
          const rule = {
            userId,
            merchantKey: key,
            direction: directionOf(movement.amount.toFixed(2)),
          };
          await tx.bankRule.upsert({
            where: { userId_merchantKey_direction: rule },
            create: { ...rule, ...applied.learned },
            update: applied.learned,
          });
        }

        await applyEntries(tx, userId);
      },
      { timeout: ENTRIES_TIMEOUT_MS },
    );
  }
}

interface Applied {
  data: Prisma.BankMovementUncheckedUpdateInput;
  /** O que vale para os próximos do mesmo estabelecimento; nulo quando não há o que ensinar. */
  learned: Pick<
    Prisma.BankRuleUncheckedCreateInput,
    'action' | 'categoryId' | 'recurrenceId'
  > | null;
}

async function ignore(tx: Tx, movement: BankMovement): Promise<Applied> {
  await undoEntry(tx, movement.id);

  return { data: {}, learned: { action: 'IGNORE', categoryId: null, recurrenceId: null } };
}

async function link(
  tx: Tx,
  userId: string,
  movement: BankMovement,
  { billKind, billId }: BankDecisionDto,
): Promise<Applied> {
  // Desfaz antes de procurar: a conta já ligada a este movimento volta a estar disponível.
  await undoEntry(tx, movement.id);
  const bill = (await loadBills(tx, userId, movement)).find(
    ({ kind, id }) => kind === billKind && id === billId,
  );

  if (!bill) {
    throw new BadRequestException({
      code: 'BANK_BILL_NOT_AVAILABLE',
      message: 'Esta conta não está mais disponível. Escolha outra.',
    });
  }

  return {
    data: await createEntry(tx, userId, toEntryInput(movement), { link: bill, categoryId: null }),
    learned: bill.recurrenceId
      ? { action: null, categoryId: null, recurrenceId: bill.recurrenceId }
      : null,
  };
}

async function count(
  tx: Tx,
  userId: string,
  movement: BankMovement,
  chosenId: string | undefined,
): Promise<Applied> {
  const direction = directionOf(movement.amount.toFixed(2));
  const type = direction === 'IN' ? TransactionType.INCOME : TransactionType.EXPENSE;

  if (chosenId) {
    const active = await lockActiveCategories(tx, [chosenId]);
    const valid = await tx.category.count({ where: { id: chosenId, userId, type } });

    if (!active.has(chosenId) || !valid) {
      throw new BadRequestException({
        code: 'CATEGORY_TYPE_MISMATCH',
        message: 'Escolha uma categoria do mesmo tipo do movimento.',
      });
    }
  }

  const learned = { action: 'COUNT' as const, categoryId: chosenId ?? null, recurrenceId: null };
  const own = await tx.transaction.findFirst({
    where: {
      id: movement.transactionId ?? undefined,
      bankMovement: { id: movement.id, createdEntry: true },
      payable: null,
      recurrenceExecution: null,
      deletedAt: null,
    },
    select: { id: true },
  });

  if (own) {
    await tx.transaction.update({ where: { id: own.id }, data: { categoryId: chosenId } });
    return { data: {}, learned };
  }

  await undoEntry(tx, movement.id);
  const key = suggestCategory(movement.pluggyCategory, direction);
  const suggested = chosenId || !key ? null : (await resolveCategories(tx, userId, [key])).get(key);

  return {
    data: await createEntry(tx, userId, toEntryInput(movement), {
      categoryId: chosenId ?? suggested ?? null,
    }),
    learned,
  };
}

const toEntryInput = ({ amount, description, occurredAt, billDate }: BankMovement) => ({
  amount: amount.toFixed(2),
  description,
  occurredAt,
  billDate,
});

async function findMovement(
  tx: Tx,
  { userId, itemIds }: Owner,
  movementId: string,
): Promise<BankMovement> {
  const movement = await tx.bankMovement.findFirst({
    where: {
      id: movementId,
      removedAt: null,
      account: { connection: { userId, itemId: { in: itemIds } } },
    },
  });

  if (!movement) {
    throw new NotFoundException({
      code: 'BANK_MOVEMENT_NOT_FOUND',
      message: 'Movimento não encontrado.',
    });
  }

  return movement;
}

const distance = ({ date }: Candidate, { occurredAt }: BankMovement) =>
  Math.abs(date.getTime() - occurredAt.getTime());

/** Um item por conta ou recorrência, com o vencimento mais próximo do movimento. */
async function loadBills(tx: Tx, userId: string, movement: BankMovement): Promise<Candidate[]> {
  const time = movement.occurredAt.getTime();
  const direction = directionOf(movement.amount.toFixed(2));
  const candidates = await loadCandidates(tx, userId, {
    gte: new Date(time - BILL_RANGE_MS),
    lte: new Date(time + BILL_RANGE_MS),
  });
  const nearest = new Map<string, Candidate>();

  for (const candidate of candidates) {
    const current = nearest.get(candidate.id);

    if (
      candidate.kind !== 'TRANSACTION' &&
      candidate.direction === direction &&
      (!current || distance(candidate, movement) < distance(current, movement))
    ) {
      nearest.set(candidate.id, candidate);
    }
  }

  return [...nearest.values()];
}
