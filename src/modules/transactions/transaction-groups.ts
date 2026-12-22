import { Prisma } from '@prisma/client';

import { normalizeText } from '../../common/utils/text.util';
import { TransactionGroupDto } from './dto/transaction-group.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';

const NO_DESCRIPTION = 'Sem descrição';

/** Junta os lançamentos do mesmo estabelecimento, do maior total para o menor. */
export function groupByMerchant(transactions: TransactionResponseDto[]): TransactionGroupDto[] {
  const itemsByKey = new Map<string, TransactionResponseDto[]>();

  for (const transaction of transactions) {
    const key = normalizeText(transaction.description ?? '');
    const items = itemsByKey.get(key);

    if (items) {
      items.push(transaction);
    } else {
      itemsByKey.set(key, [transaction]);
    }
  }

  return [...itemsByKey]
    .map(([key, items]) => ({
      key,
      name: (key && items[0].description) || NO_DESCRIPTION,
      count: items.length,
      total: items.reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0)).toFixed(2),
      items,
    }))
    .sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name, 'pt-BR'));
}
