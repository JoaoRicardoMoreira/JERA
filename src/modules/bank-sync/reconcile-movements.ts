import { normalizeText } from '../../common/utils/text.util';
import { MovementData } from './pluggy/pluggy.mapper';

export type StoredMovement = MovementData & {
  id: string;
  missingSince: Date | null;
  removedAt: Date | null;
};

export interface Reconciliation {
  matched: { stored: StoredMovement; incoming: MovementData }[];
  created: MovementData[];
  missing: StoredMovement[];
}

/**
 * Reconhece, dentro de uma conta, o mesmo movimento entre buscas. A Pluggy pode trocar o id e
 * completar a descrição, então o que não casa por id é comparado pela compra ou pela data e valor.
 */
export function reconcileMovements(
  stored: StoredMovement[],
  incoming: MovementData[],
): Reconciliation {
  const matched: Reconciliation['matched'] = [];
  const pending = new Map(incoming.map((item) => [item.pluggyId, item]));
  const unmatched = new Map<string, StoredMovement[]>();

  for (const item of stored) {
    const same = pending.get(item.pluggyId);

    if (same) {
      matched.push({ stored: item, incoming: same });
      pending.delete(item.pluggyId);
    } else {
      append(unmatched, identityKey(item), item);
    }
  }

  const candidates = new Map<string, MovementData[]>();
  for (const item of pending.values()) {
    append(candidates, identityKey(item), item);
  }

  for (const [key, news] of candidates) {
    for (const pair of pairByDescription(unmatched.get(key) ?? [], news)) {
      matched.push(pair);
      pending.delete(pair.incoming.pluggyId);
    }
  }

  const found = new Set(matched.map((pair) => pair.stored.id));

  return {
    matched,
    created: [...pending.values()],
    missing: stored.filter((item) => !item.removedAt && !found.has(item.id)),
  };
}

function identityKey(item: MovementData): string {
  return item.purchasedAt
    ? `parcela|${item.purchasedAt.getTime()}|${item.totalInstallments}|${item.installmentNumber}`
    : `avulsa|${item.occurredAt.getTime()}|${item.amount}`;
}

/** Os pares mais parecidos primeiro; entre iguais, o de mesmo valor e o que não foi removido. */
function pairByDescription(stored: StoredMovement[], incoming: MovementData[]) {
  const pairs = stored
    .flatMap((before) =>
      incoming.map((now) => ({
        stored: before,
        incoming: now,
        likeness: likeness(before.description, now.description),
      })),
    )
    .sort(
      (a, b) =>
        b.likeness - a.likeness ||
        Number(sameAmount(b)) - Number(sameAmount(a)) ||
        Number(a.stored.removedAt !== null) - Number(b.stored.removedAt !== null),
    );
  const used = new Set<StoredMovement | MovementData>();

  return pairs.flatMap(({ stored: before, incoming: now }) => {
    if (used.has(before) || used.has(now)) {
      return [];
    }

    used.add(before).add(now);
    return [{ stored: before, incoming: now }];
  });
}

const sameAmount = (pair: { stored: StoredMovement; incoming: MovementData }) =>
  pair.stored.amount === pair.incoming.amount;

function likeness(first: string, second: string): number {
  const a = normalizeText(first);
  const b = normalizeText(second);

  if (a === b) {
    return Number.MAX_SAFE_INTEGER;
  }

  let length = 0;
  while (length < a.length && a[length] === b[length]) {
    length += 1;
  }

  return length;
}

function append<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);

  if (group) {
    group.push(item);
  } else {
    groups.set(key, [item]);
  }
}
