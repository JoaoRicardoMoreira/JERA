import { BankMovement, Prisma } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { MovementData } from '../../../src/modules/bank-sync/pluggy/pluggy.mapper';

export const ENTRIES_FROM = new Date('2027-01-01T03:00:00.000Z');

export const movementData = (
  pluggyId: string,
  overrides: Partial<MovementData> = {},
): MovementData => ({
  pluggyId,
  occurredAt: new Date('2027-01-10T15:00:00.000Z'),
  description: 'Loja Exemplo',
  amount: '-100.00',
  status: 'POSTED',
  operationType: null,
  pluggyCategory: null,
  isOwnTransfer: false,
  isPersonTransfer: false,
  installmentNumber: null,
  totalInstallments: null,
  purchasedAt: null,
  billDate: null,
  ...overrides,
});

/** Uma conta e um cartão conectados, com a importação ligada desde 01/01/2027. */
export async function createTestBank(prisma: PrismaService, userId: string) {
  await prisma.bankSync.create({ data: { userId, entriesFrom: ENTRIES_FROM } });
  const { id: connectionId } = await prisma.bankConnection.create({
    data: { userId, itemId: `item-${userId}` },
  });
  const createAccount = (type: 'BANK' | 'CREDIT') =>
    prisma.bankAccount.create({
      data: { connectionId, pluggyId: `${type}-${userId}`, type, name: type, balance: 0 },
    });
  const account = await createAccount('BANK');
  const card = await createAccount('CREDIT');
  const add = (
    pluggyId: string,
    overrides: Partial<Prisma.BankMovementUncheckedCreateInput> = {},
  ): Promise<BankMovement> =>
    prisma.bankMovement.create({
      data: { ...movementData(pluggyId), accountId: account.id, ...overrides },
    });

  return { connectionId, account, card, add };
}

export const createTestPayable = (
  prisma: PrismaService,
  userId: string,
  overrides: Partial<Prisma.PayableUncheckedCreateInput> = {},
) =>
  prisma.payable.create({
    data: {
      userId,
      description: 'Conta Exemplo',
      amount: '100.00',
      competenceMonth: 1,
      competenceYear: 2027,
      dueDate: new Date('2027-01-12T12:00:00.000Z'),
      ...overrides,
    },
  });

/** Muda só a data: os temporizadores reais são usados pela conexão com o banco. */
export const fakeDate = (now: string) =>
  jest.useFakeTimers({
    now: new Date(now),
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'queueMicrotask',
      'performance',
      'hrtime',
    ],
  });
