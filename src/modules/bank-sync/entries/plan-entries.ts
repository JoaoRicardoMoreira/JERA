import { normalizeText } from '../../../common/utils/text.util';
import { MovementData } from '../pluggy/pluggy.mapper';
import { CategoryKey, suggestCategory, YIELD_CATEGORY } from './category-map';
import { countsOn } from './entry-links';
import { Candidate, Direction, directionOf, matchExisting } from './match-existing';
import { merchantKey } from './merchant-key';

export type Outcome = 'COUNTED' | 'HELD' | 'IGNORED';
export type Reason =
  | 'LEARNED'
  | 'CARD_PAYMENT'
  | 'CARD_UNMATCHED'
  | 'OWN_TRANSFER'
  | 'INVESTMENT'
  | 'REFUND'
  | 'LINKED'
  | 'LINK_DOUBT'
  | 'YIELD'
  | 'PERSON'
  | 'OTHER_INCOME'
  | 'PURCHASE';

export type EntryMovement = MovementData & {
  id: string;
  accountId: string;
  accountType: 'BANK' | 'CREDIT';
  outcome: Outcome | null;
  needsReview: boolean;
  reason: string | null;
  decidedByUser: boolean;
  /** Está ligado a uma conta, recorrência ou lançamento que já existia. */
  linked: boolean;
};

export interface LearnedRule {
  merchantKey: string;
  direction: Direction;
  action: 'COUNT' | 'IGNORE' | null;
  categoryId: string | null;
  recurrenceId: string | null;
}

export interface Verdict {
  movementId: string;
  outcome: Outcome;
  needsReview: boolean;
  reason: Reason;
  /** Categoria sugerida, que pode ainda não existir; ou a que a pessoa ensinou. */
  categoryKey?: CategoryKey;
  categoryId?: string;
  link?: Candidate;
}

const PAIR_WINDOW_MS = 5 * 24 * 60 * 60 * 1000;
export const CARD_PAYMENT_CATEGORY = 'Credit card payment';
export const INVOICE_PAYMENT_OPERATION = 'PAGAMENTO_FATURA';
const CARD_PAYMENT_TEXT = /pagamento (de fatura|cartao de credito)/;
const RESERVE_OPERATION = 'TRANSFERENCIA_SALDO_RESERVADO';
const INVESTMENT_OPERATION = 'RESGATE_APLIC_FINANCEIRA';
// Pagar um boleto ou Pix a um fundo é quitar uma conta (cartão de loja, por exemplo), não investir.
const PAYMENT_OPERATIONS = ['BOLETO', 'PIX'];
const INVESTMENT_CATEGORIES = [
  'Investments',
  'Automatic investment',
  'Fixed income',
  'Mutual funds',
  'Variable income',
  'Margin',
  'Pension',
];

/**
 * Decide o destino dos movimentos que contam a partir de `from` e que ainda não têm um, ou que esperam resposta.
 * Só revê o que já foi decidido quando descobre que era o pagamento de um cartão conectado, ou um
 * investimento tratado como outra coisa.
 * Recebe também os demais, que servem de par. Devolve só o que mudou.
 */
export function planEntries(input: {
  movements: EntryMovement[];
  from: Date;
  candidates: Candidate[];
  rules: LearnedRule[];
}): Verdict[] {
  const movements = [...input.movements].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id),
  );
  const rules = new Map(input.rules.map((rule) => [ruleKey(rule), rule]));
  const candidates = new Set(input.candidates);
  const paidCards = pairCardPayments(movements);
  const verdicts = new Map<string, Verdict>();

  const decide = (movement: EntryMovement): Omit<Verdict, 'movementId'> => {
    const direction = directionOf(movement.amount);
    const key = merchantKey(movement.description);
    const rule = rules.get(ruleKey({ merchantKey: key, direction }));
    const suggested = suggestCategory(movement.pluggyCategory, direction) ?? undefined;
    const refund = movement.accountType === 'CREDIT' && direction === 'IN';

    if (rule?.action === 'IGNORE') {
      return ignored('LEARNED');
    }

    if (isCardReceipt(movement) || paidCards.has(movement.id)) {
      return ignored('CARD_PAYMENT');
    }

    // Guardar ou resgatar o próprio dinheiro não é gasto nem renda: conta como aporte.
    if (isInvestment(movement)) {
      return ignored('INVESTMENT');
    }

    if (movement.isOwnTransfer) {
      return ignored('OWN_TRANSFER');
    }

    const purchase = refund ? findRefunded(movement, movements, verdicts) : null;

    if (purchase) {
      if (countsOn(purchase) >= input.from) {
        verdicts.set(purchase.id, { movementId: purchase.id, ...ignored('REFUND') });
      }
      return ignored('REFUND');
    }

    const match = matchExisting(movement, [...candidates], rule?.recurrenceId ?? null);

    if (match && 'link' in match) {
      candidates.delete(match.link);
      return { ...counted('LINKED'), link: match.link };
    }

    if (match) {
      return held('LINK_DOUBT');
    }

    if (rule?.action === 'COUNT') {
      return rule.categoryId
        ? { ...counted('LEARNED'), categoryId: rule.categoryId }
        : { ...counted('LEARNED'), categoryKey: suggested };
    }

    if (isCardPayment(movement)) {
      return held('CARD_UNMATCHED');
    }

    if (refund) {
      return held('REFUND');
    }

    if (direction === 'IN' && isYield(movement)) {
      return { ...counted('YIELD'), categoryKey: 'INVESTIMENTOS' };
    }

    if (movement.isPersonTransfer) {
      return direction === 'IN'
        ? held('PERSON')
        : { ...counted('PERSON'), needsReview: true, categoryKey: 'OUTROS' };
    }

    return direction === 'IN'
      ? { ...counted('OTHER_INCOME'), needsReview: true, categoryKey: suggested }
      : { ...counted('PURCHASE'), categoryKey: suggested };
  };

  for (const movement of movements) {
    const open = movement.outcome === null || movement.needsReview || isMisfiled(movement);

    // Contado antes de o lado do cartão chegar: as compras já entraram, a fatura não pode somar.
    if (
      movement.outcome === 'COUNTED' &&
      paidCards.has(movement.id) &&
      !movement.linked &&
      countsOn(movement) >= input.from
    ) {
      verdicts.set(movement.id, { movementId: movement.id, ...ignored('CARD_PAYMENT') });
      continue;
    }

    if (open && !movement.decidedByUser && countsOn(movement) >= input.from) {
      verdicts.set(movement.id, { movementId: movement.id, ...decide(movement) });
    }
  }

  const before = new Map(movements.map((movement) => [movement.id, movement]));

  return [...verdicts.values()].filter((verdict) => {
    const movement = before.get(verdict.movementId);

    return (
      movement?.outcome !== verdict.outcome ||
      movement.reason !== verdict.reason ||
      movement.needsReview !== verdict.needsReview
    );
  });
}

const ignored = (reason: Reason) => ({ outcome: 'IGNORED', needsReview: false, reason }) as const;
const held = (reason: Reason) => ({ outcome: 'HELD', needsReview: true, reason }) as const;
const counted = (reason: Reason) => ({ outcome: 'COUNTED', needsReview: false, reason }) as const;

const ruleKey = (rule: Pick<LearnedRule, 'merchantKey' | 'direction'>) =>
  `${rule.direction}|${rule.merchantKey}`;

const isCardReceipt = (movement: EntryMovement) =>
  movement.accountType === 'CREDIT' &&
  directionOf(movement.amount) === 'IN' &&
  (movement.operationType === INVOICE_PAYMENT_OPERATION ||
    movement.pluggyCategory === CARD_PAYMENT_CATEGORY);

const isCardPayment = (movement: EntryMovement) =>
  movement.accountType === 'BANK' &&
  directionOf(movement.amount) === 'OUT' &&
  (movement.pluggyCategory === CARD_PAYMENT_CATEGORY ||
    (movement.operationType === 'OPERACAO_CREDITO' &&
      CARD_PAYMENT_TEXT.test(normalizeText(movement.description))));

const isInvestment = (movement: EntryMovement) =>
  movement.accountType === 'BANK' &&
  (movement.operationType === RESERVE_OPERATION ||
    (INVESTMENT_CATEGORIES.includes(movement.pluggyCategory ?? '') &&
      !PAYMENT_OPERATIONS.includes(movement.operationType ?? '')) ||
    // Compra de ações chega com categoria de compras; o que entra por esta operação é rendimento.
    (movement.operationType === INVESTMENT_OPERATION && directionOf(movement.amount) === 'OUT'));

/** Decidido sozinho por uma regra antiga, que confundia investimento com gasto ou transferência. */
export const isMisfiled = (movement: EntryMovement) =>
  !movement.decidedByUser &&
  !movement.linked &&
  movement.reason !== 'LEARNED' &&
  (isInvestment(movement)
    ? movement.reason !== 'INVESTMENT'
    : movement.reason === 'OWN_TRANSFER' && !movement.isOwnTransfer);

const isYield = (movement: EntryMovement) =>
  movement.operationType === INVESTMENT_OPERATION || movement.pluggyCategory === YIELD_CATEGORY;

const opposite = (amount: string, other: string) => Number(amount) === -Number(other);

/** Pagamentos que saíram da conta e chegaram a um cartão conectado; cada chegada vale para um só. */
function pairCardPayments(movements: EntryMovement[]): Set<string> {
  const receipts = movements.filter(isCardReceipt);
  const paired = new Set<string>();

  for (const payment of movements.filter(isCardPayment)) {
    const distance = (receipt: EntryMovement) =>
      Math.abs(receipt.occurredAt.getTime() - payment.occurredAt.getTime());
    const [nearest] = receipts
      .filter(
        (receipt) =>
          opposite(receipt.amount, payment.amount) && distance(receipt) <= PAIR_WINDOW_MS,
      )
      .sort((a, b) => distance(a) - distance(b));

    if (nearest) {
      receipts.splice(receipts.indexOf(nearest), 1);
      paired.add(payment.id);
    }
  }

  return paired;
}

/** A compra estornada, só quando não há dúvida de qual é e a pessoa ainda não mexeu nela. */
function findRefunded(
  refund: EntryMovement,
  movements: EntryMovement[],
  verdicts: Map<string, Verdict>,
): EntryMovement | null {
  const key = merchantKey(refund.description);
  const purchases = movements.filter(
    (item) =>
      item.accountId === refund.accountId &&
      opposite(item.amount, refund.amount) &&
      item.occurredAt <= refund.occurredAt &&
      merchantKey(item.description) === key &&
      (verdicts.get(item.id)?.reason ?? item.reason) !== 'REFUND',
  );
  const [purchase] = purchases;
  const untouched =
    purchases.length === 1 &&
    !purchase.decidedByUser &&
    !purchase.linked &&
    !verdicts.get(purchase.id)?.link;

  return untouched ? purchase : null;
}
