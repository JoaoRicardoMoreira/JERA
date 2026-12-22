import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { TransactionType } from '../entities/transaction-type.enum';
import { groupByMerchant } from '../transaction-groups';

describe('groupByMerchant', () => {
  let nextId = 0;
  const entry = (description: string | null, amount: string): TransactionResponseDto => ({
    id: `t${(nextId += 1)}`,
    amount,
    type: TransactionType.EXPENSE,
    categoryId: null,
    categoryName: null,
    description,
    occurredAt: '2026-07-03T12:00:00.000Z',
    bankAccountId: null,
    installmentNumber: null,
    totalInstallments: null,
    purchasedAt: null,
    createdAt: '2026-07-03T12:00:00.000Z',
    updatedAt: '2026-07-03T12:00:00.000Z',
  });

  it('joins spellings that differ only by case, accents and spaces', () => {
    const items = [entry('Farmácia Central', '10.10'), entry('FARMACIA  CENTRAL', '20.20')];

    expect(groupByMerchant(items)).toEqual([
      { key: 'farmacia central', name: 'Farmácia Central', count: 2, total: '30.30', items },
    ]);
  });

  it('orders by total and then by name', () => {
    const groups = groupByMerchant([entry('B', '5.00'), entry('A', '5.00'), entry('C', '19.00')]);

    expect(groups.map((group) => group.name)).toEqual(['C', 'A', 'B']);
  });

  it('puts entries without description together', () => {
    const [group, ...others] = groupByMerchant([entry(null, '1.00'), entry('', '2.00')]);

    expect(others).toHaveLength(0);
    expect(group).toMatchObject({ key: '', name: 'Sem descrição', count: 2, total: '3.00' });
  });

  it('keeps the received order inside the group', () => {
    const [first, second, third] = [entry('A', '1.00'), entry('B', '9.00'), entry('A', '2.00')];
    const group = groupByMerchant([first, second, third]).find(({ key }) => key === 'a');

    expect(group?.items).toEqual([first, third]);
  });
});
