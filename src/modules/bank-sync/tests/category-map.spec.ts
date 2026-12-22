import { TransactionType } from '@prisma/client';

import { CATEGORY_NAMES, suggestCategory } from '../entries/category-map';

describe('suggestCategory', () => {
  it.each([
    ['Eating out', 'ALIMENTACAO'],
    ['Taxi and ride-hailing', 'TRANSPORTE'],
    ['Cinema, theater and concerts', 'LAZER'],
    ['Pharmacy', 'SAUDE'],
    ['Services', 'OUTROS'],
    ['Categoria que não existe', 'OUTROS'],
    [null, 'OUTROS'],
  ])('puts money out in %s under %s', (category, expected) => {
    expect(suggestCategory(category, 'OUT')).toBe(expected);
  });

  it.each([
    ['Salary', 'SALARIO'],
    ['Proceeds interests and dividends', 'INVESTIMENTOS'],
    ['Eating out', null],
    [null, null],
  ])('puts money in from %s under %s', (category, expected) => {
    expect(suggestCategory(category, 'IN')).toBe(expected);
  });

  it('gives money in only income categories', () => {
    expect(CATEGORY_NAMES.SALARIO.type).toBe(TransactionType.INCOME);
    expect(CATEGORY_NAMES.INVESTIMENTOS.type).toBe(TransactionType.INCOME);
    expect(CATEGORY_NAMES.OUTROS.type).toBe(TransactionType.EXPENSE);
  });
});
