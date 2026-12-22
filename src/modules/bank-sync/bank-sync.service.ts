import { Injectable, Logger } from '@nestjs/common';

import { saoPauloDay, saoPauloDayStart } from '../../common/utils/sao-paulo-date.util';
import { BankSyncRepository, ConnectionErrorCode, SyncErrorCode } from './bank-sync.repository';
import { BankSyncSettings } from './bank-sync.settings';
import { EntriesService } from './entries/entries.service';
import { findAnswered, toInvestments } from './investments/bank-investment.mapper';
import { BankInvestmentsRepository } from './investments/bank-investments.repository';
import { PluggyClient, PluggyError, PluggySession } from './pluggy/pluggy.client';
import { toAccountData, toMovementData } from './pluggy/pluggy.mapper';
import { PluggyAccount, PluggyItem, PluggyProductStatus } from './pluggy/pluggy.types';

const WINDOW_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const WAITING_FOR_USER = ['LOGIN_ERROR', 'WAITING_USER_INPUT', 'WAITING_USER_ACTION'];

@Injectable()
export class BankSyncService {
  private readonly logger = new Logger(BankSyncService.name);

  constructor(
    private readonly client: PluggyClient,
    private readonly repository: BankSyncRepository,
    private readonly entries: EntriesService,
    private readonly investments: BankInvestmentsRepository,
  ) {}

  /** Responde logo; a busca continua em segundo plano. */
  async start(settings: BankSyncSettings): Promise<{ started: boolean }> {
    const started = await this.repository.claim(settings.userId, new Date());

    if (started) {
      void this.run(settings);
    }

    return { started };
  }

  /** A busca em si, com a trava já obtida. Nunca rejeita: o resultado fica no banco. */
  async run(settings: BankSyncSettings): Promise<void> {
    let errorCode: SyncErrorCode | null = null;

    try {
      const session = await this.client.authenticate(settings);

      for (const itemId of settings.itemIds) {
        await this.syncConnection(session, settings, itemId);
      }

      errorCode = await this.importEntries(settings.userId);
    } catch (error) {
      errorCode = this.report('Busca bancaria interrompida', error);
    }

    try {
      await this.repository.release(settings.userId, errorCode);
    } catch (error) {
      this.report('Falha ao liberar a busca bancaria', error);
    }
  }

  private async importEntries(userId: string): Promise<SyncErrorCode | null> {
    try {
      await this.entries.importEntries(userId);
      return null;
    } catch (error) {
      this.report('Falha ao criar lancamentos', error);
      return 'ENTRIES_FAILED';
    }
  }

  private async syncConnection(
    session: PluggySession,
    settings: BankSyncSettings,
    itemId: string,
  ): Promise<void> {
    const { userId } = settings;
    let item: PluggyItem;
    let accounts: PluggyAccount[];

    try {
      item = await session.getItem(itemId);
      const problem = findProblem(item);

      if (problem) {
        this.logger.warn(`Banco nao atualizado: ${problem}.`);
        await this.repository.saveConnection(userId, itemId, { errorCode: problem });
        return;
      }

      accounts = await session.getAccounts(itemId);

      if (!accounts.length) {
        throw new PluggyError('UNAVAILABLE');
      }
    } catch (error) {
      const errorCode = toConnectionError(this.report('Falha ao consultar um banco', error));
      await this.repository.saveConnection(userId, itemId, { errorCode });
      return;
    }

    const connection = await this.repository.saveConnection(userId, itemId, { errorCode: null });
    // A mesma data em todas as contas permite saber depois quais deixaram de vir.
    const now = new Date();
    let failed = false;

    for (const account of accounts) {
      try {
        await this.syncAccount(session, connection.id, account, now);
      } catch (error) {
        this.report('Falha ao atualizar uma conta', error);
        failed = true;
      }
    }

    try {
      const investments = await session.getInvestments(itemId);
      const found = toInvestments(accounts, investments);
      const { unconfirmed } = await this.investments.save(
        settings,
        connection.id,
        found,
        now,
        findAnswered(accounts, investments, item.statusDetail),
      );
      this.logger.log(`Investimentos atualizados: ${found.length} lidos.`);

      if (unconfirmed) {
        throw new PluggyError('UNAVAILABLE');
      }
    } catch (error) {
      this.report('Falha ao atualizar os investimentos', error);
      failed = true;
    }

    await this.repository.saveConnection(
      userId,
      itemId,
      failed ? { errorCode: 'UNAVAILABLE' } : { ...readFreshness(item, accounts), syncedAt: now },
    );
  }

  private async syncAccount(
    session: PluggySession,
    connectionId: string,
    account: PluggyAccount,
    now: Date,
  ): Promise<void> {
    const previous = await this.repository.findAccountSync(account.id);
    const from = firstDay(now, previous?.lastSyncedAt ?? null);
    const transactions = await session.getTransactions(account.id, from);
    const { created, updated, removed } = await this.repository.saveAccount(
      connectionId,
      toAccountData(account),
      transactions.map((transaction) => toMovementData(transaction, account)),
      saoPauloDayStart(from),
      now,
    );

    this.logger.log(
      `Conta atualizada: ${transactions.length} lidos, ${created} novos, ${updated} alterados, ${removed} removidos.`,
    );
  }

  /** Registra só o código ou o nome do erro: a mensagem pode trazer dados do extrato. */
  private report(context: string, error: unknown): PluggyError['code'] {
    if (error instanceof PluggyError) {
      this.logger.warn(`${context}: ${error.code}.`);
      return error.code;
    }

    this.logger.error(`${context}: ${error instanceof Error ? error.name : 'erro desconhecido'}.`);
    return 'UNAVAILABLE';
  }
}

function findProblem(item: PluggyItem): ConnectionErrorCode | null {
  if (item.status === 'UPDATED') {
    return null;
  }

  if (item.status === 'UPDATING') {
    return 'UPDATING';
  }

  return WAITING_FOR_USER.includes(item.status) ||
    item.executionStatus?.startsWith('USER_AUTHORIZATION')
    ? 'NEEDS_AUTHORIZATION'
    : 'UNAVAILABLE';
}

/** Quando parte dos dados não veio, vale a data da parte mais antiga, e não a da última leitura. */
function readFreshness(
  item: PluggyItem,
  accounts: PluggyAccount[],
): { errorCode: ConnectionErrorCode | null; dataUpdatedAt?: Date } {
  const { accounts: balances, transactions, creditCards, investments } = item.statusDetail ?? {};
  const hasCard = accounts.some((account) => account.type === 'CREDIT');
  // Há bancos que nunca entregam investimentos: isso não é atraso.
  const known = investments?.lastUpdatedAt ? investments : null;
  const late = [balances, transactions, known, hasCard ? creditCards : null].filter(
    (product): product is PluggyProductStatus => product?.isUpdated === false,
  );
  const dates = late.length ? late.map((product) => product.lastUpdatedAt) : [item.lastUpdatedAt];
  const [oldest] = dates.filter((date): date is string => !!date).sort();

  return {
    errorCode: late.length ? 'PARTIAL' : null,
    dataUpdatedAt: oldest ? new Date(oldest) : undefined,
  };
}

function toConnectionError(code: PluggyError['code']): ConnectionErrorCode {
  return code === 'ITEM_NOT_FOUND' ? code : 'UNAVAILABLE';
}

/**
 * Doze meses na primeira vez. Depois, 60 dias antes da última busca, e não de hoje: assim, uma pausa
 * longa não deixa um buraco no extrato.
 */
function firstDay(now: Date, lastSyncedAt: Date | null): string {
  const today = saoPauloDay(now);
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const oldest = new Date(`${yearAgo}T00:00:00.000Z`).toISOString().slice(0, 10);

  if (!lastSyncedAt) {
    return oldest;
  }

  const recent = saoPauloDay(new Date(lastSyncedAt.getTime() - WINDOW_DAYS * DAY_MS));

  return recent > oldest ? recent : oldest;
}
