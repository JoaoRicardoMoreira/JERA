import { PrismaService } from '../../../src/database/prisma.service';
import { BankStatementRepository } from '../../../src/modules/bank-sync/bank-statement.repository';
import {
  cleanupDatabase,
  createPrismaService,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('BankStatementRepository integration', () => {
  let prisma: PrismaService;
  let repository: BankStatementRepository;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new BankStatementRepository(prisma);
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const createAccount = (userId: string, itemId: string, type: 'BANK' | 'CREDIT' = 'BANK') =>
    prisma.bankAccount.create({
      data: {
        pluggyId: `${itemId}-${type}`,
        type,
        name: `${itemId} ${type}`,
        balance: '10.00',
        connection: {
          connectOrCreate: { where: { itemId }, create: { itemId, userId } },
        },
      },
    });

  it('shows only the configured banks of the user', async () => {
    const owner = await createTestUser(prisma);
    const other = await createTestUser(prisma);
    await createAccount(owner.id, 'mine', 'CREDIT');
    const mine = await createAccount(owner.id, 'mine');
    const old = await createAccount(owner.id, 'not-configured');
    const foreign = await createAccount(other.id, 'foreign');
    const items = ['mine', 'foreign'];

    const connections = await repository.findConnections(owner.id, items);
    expect(connections.map((item) => item.itemId)).toEqual(['mine']);
    expect(connections[0].accounts.map((item) => item.type)).toEqual(['BANK', 'CREDIT']);

    expect(await repository.findAccount(owner.id, items, mine.id)).toEqual({ id: mine.id });
    expect(await repository.findAccount(owner.id, items, old.id)).toBeNull();
    expect(await repository.findAccount(owner.id, items, foreign.id)).toBeNull();
  });

  it('pages the movements of the period, newest first, without the removed ones', async () => {
    const { id: userId } = await createTestUser(prisma);
    const { id: accountId } = await createAccount(userId, 'mine');
    const same = new Date('2026-12-10T12:00:00.000Z');
    const create = (pluggyId: string, occurredAt: Date, removedAt: Date | null = null) => ({
      accountId,
      pluggyId,
      occurredAt,
      removedAt,
      description: pluggyId,
      amount: '-1.00',
      status: 'POSTED' as const,
    });
    await prisma.bankMovement.createMany({
      data: [
        create('before', new Date('2026-12-01T02:59:59.000Z')),
        create('first', new Date('2026-12-01T03:00:00.000Z')),
        create('tie-1', same),
        create('tie-2', same),
        create('tie-3', same),
        create('last', new Date('2027-01-01T01:00:00.000Z')),
        create('after', new Date('2027-01-01T03:00:00.000Z')),
        create('removed', same, same),
      ],
    });
    const period = {
      gte: new Date('2026-12-01T03:00:00.000Z'),
      lt: new Date('2027-01-01T03:00:00.000Z'),
    };
    const pages = await Promise.all(
      [1, 2, 3].map((page) => repository.findMovements(accountId, period, { page, limit: 2 })),
    );
    const names = pages.flatMap((page) => page.items.map((item) => item.description));

    expect(pages[0].meta).toMatchObject({ totalItems: 5, totalPages: 3 });
    expect([names[0], names[4]]).toEqual(['last', 'first']);
    expect(names.slice(1, 4).sort()).toEqual(['tie-1', 'tie-2', 'tie-3']);
  });
});
