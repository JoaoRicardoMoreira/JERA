import { Injectable } from '@nestjs/common';
import { BankMovement } from '@prisma/client';

import { saoPauloDay } from '../../common/utils/sao-paulo-date.util';
import { PrismaService } from '../../database/prisma.service';
import { lockEntries, NO_DESTINATION, refreshEntries, undoEntry } from './entries/entry-links';
import { PluggyError, PluggyErrorCode } from './pluggy/pluggy.client';
import { AccountData, MovementData } from './pluggy/pluggy.mapper';
import { reconcileMovements, StoredMovement } from './reconcile-movements';
import { updateTogether } from './update-together';

export type ConnectionErrorCode =
  'NEEDS_AUTHORIZATION' | 'ITEM_NOT_FOUND' | 'UPDATING' | 'PARTIAL' | 'UNAVAILABLE';

/** `ENTRIES_FAILED`: o extrato foi atualizado, mas os lançamentos não. */
export type SyncErrorCode = PluggyErrorCode | 'ENTRIES_FAILED';

// Um reinício do servidor no meio da busca não pode travar as próximas.
export const LOCK_LIFETIME_MS = 10 * 60 * 1000;
const SAVE_TIMEOUT_MS = 30_000;

@Injectable()
export class BankSyncRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Reserva a busca para quem chamou; `false` quando já há outra em andamento. */
  async claim(userId: string, now: Date): Promise<boolean> {
    await this.prisma.bankSync.createMany({ data: [{ userId }], skipDuplicates: true });
    const { count } = await this.prisma.bankSync.updateMany({
      where: {
        userId,
        OR: [
          { runningSince: null },
          { runningSince: { lt: new Date(now.getTime() - LOCK_LIFETIME_MS) } },
        ],
      },
      data: { runningSince: now, lastAttemptAt: now },
    });

    return count === 1;
  }

  async release(userId: string, errorCode: SyncErrorCode | null): Promise<void> {
    await this.prisma.bankSync.update({
      where: { userId },
      data: { runningSince: null, errorCode },
    });
  }

  /** Datas omitidas ficam como estavam: uma falha não apaga a última busca boa. */
  saveConnection(
    userId: string,
    itemId: string,
    result: { errorCode: ConnectionErrorCode | null; dataUpdatedAt?: Date; syncedAt?: Date },
  ): Promise<{ id: string }> {
    const data = {
      userId,
      errorCode: result.errorCode,
      dataUpdatedAt: result.dataUpdatedAt,
      lastSyncedAt: result.syncedAt,
    };

    return this.prisma.bankConnection.upsert({
      where: { itemId },
      create: { itemId, ...data },
      update: data,
      select: { id: true },
    });
  }

  findAccountSync(pluggyId: string): Promise<{ lastSyncedAt: Date | null } | null> {
    return this.prisma.bankAccount.findUnique({
      where: { pluggyId },
      select: { lastSyncedAt: true },
    });
  }

  /** Grava a conta e seus movimentos por inteiro ou nada. `from` é o início do período buscado. */
  saveAccount(
    connectionId: string,
    account: AccountData,
    movements: MovementData[],
    from: Date,
    now: Date,
  ): Promise<{ created: number; updated: number; removed: number }> {
    return this.prisma.$transaction(
      async (tx) => {
        const { userId } = await tx.bankConnection.findUniqueOrThrow({
          where: { id: connectionId },
          select: { userId: true },
        });
        await lockEntries(tx, userId);

        const data = { ...account, connectionId, lastSyncedAt: now };
        const { id: accountId } = await tx.bankAccount.upsert({
          where: { pluggyId: account.pluggyId },
          create: data,
          update: data,
          select: { id: true },
        });
        const stored = (await tx.bankMovement.findMany({ where: { accountId } })).map(toStored);
        const { matched, created, missing } = reconcileMovements(stored, movements);
        // Sem a fatura nesta busca, vale a última informada: a compra não volta ao mês em que foi feita.
        for (const { stored: before, incoming } of matched) {
          incoming.billDate ??= before.billDate;
        }
        const missingInWindow = missing.filter((item) => item.occurredAt >= from);

        if (!movements.length && missingInWindow.length) {
          throw new PluggyError('UNAVAILABLE');
        }

        const changed = matched.filter(({ stored: before, incoming }) => differs(before, incoming));
        await refreshEntries(tx, changed);
        await updateTogether(
          changed.map(({ stored: before, incoming }) => ({
            id: before.id,
            data: { ...changesIn(before, incoming), missingSince: null, removedAt: null },
          })),
          (ids, data) => tx.bankMovement.updateMany({ where: { id: { in: ids } }, data }),
        );

        await tx.bankMovement.createMany({
          data: created.map((item) => ({ ...item, accountId })),
        });

        const today = saoPauloDay(now);
        const newlyMissing = missingInWindow.filter((item) => !item.missingSince);
        const removed = missingInWindow.filter(
          (item) => item.missingSince && saoPauloDay(item.missingSince) !== today,
        );
        await tx.bankMovement.updateMany({
          where: { id: { in: newlyMissing.map((item) => item.id) } },
          data: { missingSince: now },
        });
        await tx.bankMovement.updateMany({
          where: { id: { in: removed.map((item) => item.id) } },
          data: { removedAt: now },
        });

        // Se o movimento voltar, é avaliado de novo; só um "não conta" da pessoa continua valendo.
        for (const { id } of removed) {
          await undoEntry(tx, id);
        }
        await tx.bankMovement.updateMany({
          where: {
            id: { in: removed.map((item) => item.id) },
            NOT: { decidedByUser: true, outcome: 'IGNORED' },
          },
          data: NO_DESTINATION,
        });

        return { created: created.length, updated: changed.length, removed: removed.length };
      },
      { timeout: SAVE_TIMEOUT_MS },
    );
  }
}

function toStored(row: BankMovement): StoredMovement {
  return { ...row, amount: row.amount.toFixed(2) };
}

function differs(stored: StoredMovement, incoming: MovementData): boolean {
  return (
    stored.missingSince !== null ||
    stored.removedAt !== null ||
    Object.keys(changesIn(stored, incoming)).length > 0
  );
}

function changesIn(stored: StoredMovement, incoming: MovementData): Partial<MovementData> {
  return Object.fromEntries(
    (Object.keys(incoming) as (keyof MovementData)[])
      .filter((key) => stored[key]?.valueOf() !== incoming[key]?.valueOf())
      .map((key) => [key, incoming[key]]),
  );
}
