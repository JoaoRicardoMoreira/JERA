import { Injectable, NotFoundException } from '@nestjs/common';
import { BankSync, Prisma } from '@prisma/client';

import { PaginatedResult } from '../../common/interfaces/pagination.interface';
import { saoPauloDay, saoPauloMonthRange } from '../../common/utils/sao-paulo-date.util';
import { BankStatementRepository, MovementDetails } from './bank-statement.repository';
import { ConnectionErrorCode, LOCK_LIFETIME_MS } from './bank-sync.repository';
import { BankSyncSettings } from './bank-sync.settings';
import { BankCommitmentsDto } from './dto/bank-commitments.dto';
import { BankMovementQueryDto } from './dto/bank-movement-query.dto';
import { BankMovementDto, BankPendingMovementDto } from './dto/bank-movement.dto';
import {
  BankAccountDto,
  BankKeysStatus,
  BankProblemDto,
  BankStatusDto,
} from './dto/bank-status.dto';
import { countsOn } from './entries/entry-links';
import { merchantKey } from './entries/merchant-key';

const HOUR_MS = 60 * 60 * 1000;
const FRESH_FOR_MS = 12 * HOUR_MS;
const RETRY_AFTER_MS = HOUR_MS;
const KEYS_WARNING_DAYS = 15;
const COMMITTED_MONTHS = 6;
const PENDING_LIMIT = 100;

type Connection = Awaited<ReturnType<BankStatementRepository['findConnections']>>[number];

@Injectable()
export class BankStatementService {
  constructor(private readonly repository: BankStatementRepository) {}

  async getStatus(settings: BankSyncSettings): Promise<BankStatusDto> {
    const [sync, connections, pending] = await Promise.all([
      this.repository.findSync(settings.userId),
      this.repository.findConnections(settings.userId, settings.itemIds),
      this.repository.findPending(settings.userId, settings.itemIds),
    ]);
    const now = Date.now();
    const within = (date: Date | null | undefined, period: number) =>
      !!date && now - date.getTime() < period;
    const syncing = within(sync?.runningSince, LOCK_LIFETIME_MS);
    const fresh =
      connections.length === settings.itemIds.length &&
      connections.every((connection) => within(connection.lastSyncedAt, FRESH_FOR_MS));
    const syncedAt = connections
      .flatMap((connection) => connection.lastSyncedAt ?? [])
      .sort((a, b) => a.getTime() - b.getTime());

    return {
      syncing,
      syncDue: !syncing && !fresh && !within(sync?.lastAttemptAt, RETRY_AFTER_MS),
      lastSyncedAt: syncedAt[0] ?? null,
      keys: keysStatus(settings.secretExpiresOn, sync),
      keysExpireOn: settings.secretExpiresOn?.toISOString().slice(0, 10) ?? null,
      accounts: connections.flatMap(toAccounts).sort(missingLast),
      problems: findProblems(sync, connections),
      entries: {
        startDate: sync?.entriesFrom ? saoPauloDay(sync.entriesFrom) : settings.startDate,
        active: Boolean(sync?.entriesFrom),
        failed: sync?.errorCode === 'ENTRIES_FAILED',
        pendingCount: pending.length,
        heldTotal: pending
          .filter(({ outcome }) => outcome === 'HELD')
          .reduce((total, { amount }) => total.plus(amount.abs()), new Prisma.Decimal(0))
          .toFixed(2),
      },
    };
  }

  async getPending(settings: BankSyncSettings): Promise<BankPendingMovementDto[]> {
    const pending = await this.repository.findPending(settings.userId, settings.itemIds);

    return pending
      .slice(0, PENDING_LIMIT)
      .map((item) => ({ ...toMovement(item), accountName: item.account.name }));
  }

  async getCommitments(settings: BankSyncSettings): Promise<BankCommitmentsDto> {
    const now = new Date();
    const installments = await this.repository.findFutureInstallments(
      settings.userId,
      settings.itemIds,
      now,
    );
    const sum = (items: typeof installments) =>
      items.reduce((total, { amount }) => total.minus(amount), new Prisma.Decimal(0)).toFixed(2);
    const [year, month] = saoPauloDay(now).split('-').map(Number);

    return {
      months: Array.from({ length: COMMITTED_MONTHS }, (_, index) => {
        const first = new Date(Date.UTC(year, month + index, 1));
        const prefix = first.toISOString().slice(0, 7);

        return {
          month: first.getUTCMonth() + 1,
          year: first.getUTCFullYear(),
          total: sum(installments.filter((item) => saoPauloDay(countsOn(item)).startsWith(prefix))),
        };
      }),
      remainingTotal: sum(installments),
    };
  }

  async getMovements(
    settings: BankSyncSettings,
    query: BankMovementQueryDto,
  ): Promise<PaginatedResult<BankMovementDto>> {
    const account = await this.repository.findAccount(
      settings.userId,
      settings.itemIds,
      query.accountId,
    );

    if (!account) {
      throw new NotFoundException({
        code: 'BANK_ACCOUNT_NOT_FOUND',
        message: 'Conta bancária não encontrada.',
      });
    }

    const { items, meta } = await this.repository.findMovements(
      account.id,
      saoPauloMonthRange(query.year, query.month),
      { page: query.page, limit: query.limit },
    );

    return {
      items: items.map(toMovement),
      meta,
    };
  }
}

const isLinked = (item: MovementDetails) =>
  Boolean(item.payableId || item.executionId || (item.transactionId && !item.createdEntry));

const toMovement = (item: MovementDetails): BankMovementDto => ({
  id: item.id,
  occurredAt: item.occurredAt,
  description: item.description,
  amount: item.amount.toFixed(2),
  status: item.status,
  installmentNumber: item.installmentNumber,
  totalInstallments: item.totalInstallments,
  outcome: item.outcome,
  needsReview: item.needsReview,
  reason: item.reason,
  transactionId: item.transactionId,
  categoryId: item.transaction?.categoryId ?? null,
  categoryName: item.transaction?.category?.name ?? null,
  linked: isLinked(item),
  merchantKey: merchantKey(item.description) || null,
});

const optionalMoney = (value: Prisma.Decimal | null) => value?.toFixed(2) ?? null;

/** Uma conta que não veio na última busca completa continua visível, mas com a própria data. */
function toAccounts(connection: Connection): BankAccountDto[] {
  return connection.accounts.map((account) => {
    const missing =
      connection.lastSyncedAt !== null &&
      (account.lastSyncedAt === null || account.lastSyncedAt < connection.lastSyncedAt);

    return {
      id: account.id,
      type: account.type,
      name: account.name,
      balance: account.balance.toFixed(2),
      reservedBalance: account.reservedBalance.toFixed(2),
      creditLimit: optionalMoney(account.creditLimit),
      availableLimit: optionalMoney(account.availableLimit),
      dueDate: account.dueDate,
      dataUpdatedAt: missing ? account.lastSyncedAt : connection.dataUpdatedAt,
      problem: missing ? 'MISSING' : (connection.errorCode as ConnectionErrorCode | null),
    };
  });
}

const missingLast = (a: BankAccountDto, b: BankAccountDto) =>
  Number(a.problem === 'MISSING') - Number(b.problem === 'MISSING');

function keysStatus(expiresOn: Date | null, sync: BankSync | null): BankKeysStatus {
  if (sync?.errorCode === 'KEYS_REJECTED') {
    return 'REJECTED';
  }

  if (!expiresOn) {
    return 'OK';
  }

  const today = new Date(`${saoPauloDay(new Date())}T00:00:00.000Z`);
  const daysLeft = (expiresOn.getTime() - today.getTime()) / (24 * HOUR_MS);

  if (daysLeft <= 0) {
    return 'EXPIRED';
  }

  return daysLeft <= KEYS_WARNING_DAYS ? 'EXPIRING' : 'OK';
}

/** Um aviso por tipo de problema. Se a própria Pluggy não respondeu, vale para todas as contas. */
function findProblems(sync: BankSync | null, connections: Connection[]): BankProblemDto[] {
  const names = new Map<ConnectionErrorCode, Set<string>>();

  for (const connection of connections) {
    const code = (connection.errorCode ??
      (sync?.errorCode === 'UNAVAILABLE' ? 'UNAVAILABLE' : null)) as ConnectionErrorCode | null;

    if (code) {
      const group = names.get(code) ?? new Set<string>();
      connection.accounts.forEach((account) => group.add(account.name));
      names.set(code, group);
    }
  }

  if (sync?.errorCode === 'UNAVAILABLE' && !connections.length) {
    names.set('UNAVAILABLE', new Set());
  }

  return [...names].map(([code, accountNames]) => ({ code, accountNames: [...accountNames] }));
}
