import { Category, Prisma, TransactionType } from '@prisma/client';

import { normalizeText } from '../../../common/utils/text.util';
import { CATEGORY_NAMES, CategoryKey } from './category-map';

type Tx = Prisma.TransactionClient;

/**
 * Categoria da pessoa para cada chave, criada no primeiro uso. A ligação fica guardada, então
 * renomear não a perde. Se a pessoa excluiu a categoria, o gasto vai para Outros.
 */
export async function resolveCategories(
  tx: Tx,
  userId: string,
  keys: CategoryKey[],
): Promise<Map<CategoryKey, string | null>> {
  const resolved = new Map<CategoryKey, string | null>();

  if (!keys.length) {
    return resolved;
  }

  const links = await tx.bankCategoryLink.findMany({
    where: { userId },
    include: { category: true },
  });
  const linked = new Map(links.map((link) => [link.key, link.category]));
  const categories = await tx.category.findMany({ where: { userId } });

  const resolve = async (key: CategoryKey): Promise<string | null> => {
    const known = resolved.get(key);

    if (known !== undefined) {
      return known;
    }

    const { type } = CATEGORY_NAMES[key];
    const category = linked.get(key) ?? (await findOrCreate(tx, userId, key, categories));
    const id = category.deletedAt
      ? key === 'OUTROS' || type === TransactionType.INCOME
        ? null
        : await resolve('OUTROS')
      : category.id;

    resolved.set(key, id);
    return id;
  };

  for (const key of new Set(keys)) {
    await resolve(key);
  }

  return resolved;
}

async function findOrCreate(
  tx: Tx,
  userId: string,
  key: CategoryKey,
  categories: Category[],
): Promise<Category> {
  const { name, type } = CATEGORY_NAMES[key];
  const same = categories.filter(
    (category) => category.type === type && normalizeText(category.name) === normalizeText(name),
  );
  const category =
    same.find(({ deletedAt }) => !deletedAt) ??
    same[0] ??
    (await tx.category.create({ data: { userId, name, type } }));

  await tx.bankCategoryLink.create({ data: { userId, key, categoryId: category.id } });
  return category;
}

/** Só as que ainda existem, presas até o fim da transação para não serem excluídas no meio. */
export async function lockActiveCategories(tx: Tx, ids: string[]): Promise<Set<string>> {
  if (!ids.length) {
    return new Set();
  }

  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM categories
    WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) AND deleted_at IS NULL
    ORDER BY id
    FOR SHARE`;

  return new Set(rows.map(({ id }) => id));
}
