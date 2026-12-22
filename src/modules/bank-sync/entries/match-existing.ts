import { Prisma } from '@prisma/client';

import { saoPauloDay } from '../../../common/utils/sao-paulo-date.util';

export type Direction = 'IN' | 'OUT';

/** Conta, recorrência ou lançamento que já existe no Jera e pode ser o mesmo movimento do banco. */
export interface Candidate {
  kind: 'PAYABLE' | 'RECURRENCE' | 'TRANSACTION';
  id: string;
  direction: Direction;
  /** Sempre positivo, como em contas e lançamentos. */
  amount: string;
  date: Date;
  recurrenceId: string | null;
  /** Falso só para o lançamento digitado, que já nasce com a data certa. */
  fromBill: boolean;
}

export type Match = { link: Candidate } | { doubt: true } | null;

const DAY_MS = 24 * 60 * 60 * 1000;
const BILL_DAYS = 5;
const MANUAL_DAYS = 3;
const SAME_BILL = 0.1;
const MAYBE_SAME_BILL = 0.3;

export const directionOf = (amount: string): Direction => (Number(amount) < 0 ? 'OUT' : 'IN');

/** `knownRecurrenceId` é a conta que a pessoa já associou a este estabelecimento. */
export function matchExisting(
  movement: { amount: string; occurredAt: Date },
  candidates: Candidate[],
  knownRecurrenceId: string | null,
): Match {
  const amount = new Prisma.Decimal(movement.amount).abs();
  const direction = directionOf(movement.amount);
  const day = Date.parse(saoPauloDay(movement.occurredAt));
  const known = (candidate: Candidate) =>
    knownRecurrenceId !== null && candidate.recurrenceId === knownRecurrenceId;
  const within = (candidate: Candidate, share: number) =>
    amount.minus(candidate.amount).abs().lte(new Prisma.Decimal(candidate.amount).times(share));

  const near = candidates.filter(
    (candidate) =>
      candidate.direction === direction &&
      Math.abs(day - Date.parse(candidate.date.toISOString().slice(0, 10))) <=
        (candidate.fromBill ? BILL_DAYS : MANUAL_DAYS) * DAY_MS,
  );
  const same = near.filter((candidate) => within(candidate, known(candidate) ? SAME_BILL : 0));
  const sameAndKnown = same.filter(known);
  const [link, ...others] = sameAndKnown.length ? sameAndKnown : same;

  if (link) {
    return others.length ? { doubt: true } : { link };
  }

  return near.some((candidate) => known(candidate) && within(candidate, MAYBE_SAME_BILL))
    ? { doubt: true }
    : null;
}
