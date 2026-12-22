import { Prisma } from '@prisma/client';

import { normalizeText } from '../../../common/utils/text.util';
import { PluggyAccount, PluggyInvestment, PluggyItem, PluggyReserve } from '../pluggy/pluggy.types';

export const RESERVE_KIND = 'RESERVE';

export interface InvestmentData {
  /** Identifica o investimento entre buscas; os ids do banco mudam a cada depósito. */
  key: string;
  kind: string;
  name: string;
  /** Líquido: já sem os impostos. */
  balance: string;
  /** Nulo quando o banco não informa. */
  investedAmount: string | null;
  rate: string | null;
  rateType: string | null;
}

/** Do que o banco falou nesta busca. O que falta em uma parte sem resposta não foi resgatado. */
export interface Answered {
  reserves: boolean;
  investments: boolean;
}

export function findAnswered(
  accounts: PluggyAccount[],
  investments: PluggyInvestment[],
  status?: PluggyItem['statusDetail'],
): Answered {
  const reserves = accounts.flatMap(({ bankData }) => bankData?.reservedBalances ?? []);

  return {
    // Lista vazia é "não tem cofrinho"; sem a lista, o banco não disse nada.
    reserves:
      accounts.some(({ bankData }) => bankData?.reservedBalances) &&
      reserves.every(hasBalance) &&
      status?.accounts?.isUpdated !== false,
    // O que foi resgatado continua vindo, com saldo zero: lista vazia não prova resgate.
    investments: investments.length > 0 && status?.investments?.isUpdated !== false,
  };
}

/** Cofrinhos das contas e investimentos do banco, com os depósitos iguais somados em um só. */
export function toInvestments(
  accounts: PluggyAccount[],
  investments: PluggyInvestment[],
): InvestmentData[] {
  const groups = new Map<string, InvestmentData>();

  for (const item of [
    ...accounts.flatMap(readReserves),
    ...investments.filter(inReais).map(readInvestment),
  ]) {
    const group = groups.get(item.key);
    groups.set(item.key, group ? merge(group, item) : item);
  }

  return [...groups.values()];
}

function readReserves(account: PluggyAccount): InvestmentData[] {
  return (account.bankData?.reservedBalances ?? []).filter(hasBalance).map((reserve) => {
    const amounts = reserve.availableAmounts ?? [];
    const name = fit(reserve.name?.trim() || 'Reserva', 160);
    const { indexer, postFixedIndexerPercentage } =
      amounts.find(({ remuneration }) => remuneration)?.remuneration ?? {};

    return {
      key: toKey(RESERVE_KIND, account.id, name),
      kind: RESERVE_KIND,
      name,
      balance: sum(amounts.map(({ amount }) => amount)),
      investedAmount: null,
      // Aqui a taxa vem como fração (1,2); nos investimentos, como porcentagem (120).
      rate:
        postFixedIndexerPercentage == null
          ? null
          : new Prisma.Decimal(postFixedIndexerPercentage).times(100).toFixed(2),
      rateType: fitOptional(indexer, 20),
    };
  });
}

function readInvestment(item: PluggyInvestment): InvestmentData {
  const name = fit(item.name?.trim() || 'Investimento', 160);
  const rate = item.rate == null ? null : new Prisma.Decimal(item.rate).toFixed(2);
  const withdrawn = item.status === 'TOTAL_WITHDRAWAL';
  // Na renda fixa, o código muda a cada depósito; nos demais, é ele que diz qual é o ativo.
  const asset = item.type === 'FIXED_INCOME' ? '' : (item.code ?? item.isin ?? '');

  return {
    key: toKey(item.type, item.subtype ?? '', item.rateType ?? '', rate ?? '', asset || name),
    kind: fit(item.type, 30),
    name,
    balance: withdrawn ? '0.00' : sum([item.balance]),
    investedAmount: withdrawn
      ? '0.00'
      : item.amountOriginal == null
        ? null
        : sum([item.amountOriginal]),
    rate,
    rateType: fitOptional(item.rateType, 20),
  };
}

const merge = (group: InvestmentData, item: InvestmentData): InvestmentData => ({
  ...group,
  balance: sum([group.balance, item.balance]),
  investedAmount:
    group.investedAmount === null || item.investedAmount === null
      ? null
      : sum([group.investedAmount, item.investedAmount]),
});

const hasBalance = ({ availableAmounts }: PluggyReserve) => Boolean(availableAmounts?.length);
const inReais = ({ currencyCode }: PluggyInvestment) => !currencyCode || currencyCode === 'BRL';
const toKey = (...[kind, ...parts]: string[]) =>
  fit([kind, ...parts.map((part) => normalizeText(part))].join('|'), 255);
const sum = (values: Prisma.Decimal.Value[]) =>
  values
    .reduce<Prisma.Decimal>((total, value) => total.plus(value), new Prisma.Decimal(0))
    .toFixed(2);
const fit = (value: string, max: number) => Array.from(value).slice(0, max).join('');
const fitOptional = (value: string | null | undefined, max: number) =>
  value ? fit(value, max) : null;
