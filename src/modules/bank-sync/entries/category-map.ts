import { TransactionType } from '@prisma/client';

const { EXPENSE, INCOME } = TransactionType;

/** Nome dado à categoria quando a pessoa ainda não tem uma equivalente. */
export const CATEGORY_NAMES = {
  ALIMENTACAO: { name: 'Alimentação', type: EXPENSE },
  MERCADO: { name: 'Mercado', type: EXPENSE },
  TRANSPORTE: { name: 'Transporte', type: EXPENSE },
  MORADIA: { name: 'Moradia', type: EXPENSE },
  CASA: { name: 'Casa', type: EXPENSE },
  SAUDE: { name: 'Saúde', type: EXPENSE },
  BEM_ESTAR: { name: 'Academia e bem-estar', type: EXPENSE },
  COMPRAS: { name: 'Compras', type: EXPENSE },
  PETS: { name: 'Pets', type: EXPENSE },
  LAZER: { name: 'Lazer', type: EXPENSE },
  VIAGEM: { name: 'Viagem', type: EXPENSE },
  ASSINATURAS: { name: 'Assinaturas e telefonia', type: EXPENSE },
  EDUCACAO: { name: 'Educação', type: EXPENSE },
  TARIFAS: { name: 'Tarifas', type: EXPENSE },
  OUTROS: { name: 'Outros', type: EXPENSE },
  INVESTIMENTOS: { name: 'Investimentos', type: INCOME },
  SALARIO: { name: 'Salário', type: INCOME },
} as const satisfies Record<string, { name: string; type: TransactionType }>;

export type CategoryKey = keyof typeof CATEGORY_NAMES;

export const YIELD_CATEGORY = 'Proceeds interests and dividends';

const EXPENSES: Partial<Record<CategoryKey, string[]>> = {
  ALIMENTACAO: ['Food and drinks', 'Eating out', 'Food delivery'],
  MERCADO: ['Groceries'],
  TRANSPORTE: [
    'Transportation',
    'Taxi and ride-hailing',
    'Public transportation',
    'Car rental',
    'Bicycle',
    'Automotive',
    'Gas stations',
    'Parking',
    'Tolls and in vehicle payment',
    'Vehicle ownership taxes and fees',
    'Vehicle maintenance',
    'Traffic tickets',
    'Vehicle insurance',
  ],
  MORADIA: [
    'Housing',
    'Rent',
    'Utilities',
    'Water',
    'Electricity',
    'Gas',
    'Urban land and building tax',
    'Home insurance',
    'Real estate financing',
  ],
  CASA: ['Houseware'],
  SAUDE: [
    'Healthcare',
    'Dentist',
    'Pharmacy',
    'Optometry',
    'Hospital clinics and labs',
    'Health insurance',
  ],
  BEM_ESTAR: ['Wellness and fitness', 'Gyms and fitness centers', 'Sports practice', 'Wellness'],
  COMPRAS: [
    'Shopping',
    'Online shopping',
    'Electronics',
    'Clothing',
    'Kids and toys',
    'Bookstore',
    'Sports goods',
    'Office supplies',
  ],
  PETS: ['Pet supplies and vet'],
  LAZER: [
    'Leisure',
    'Tickets',
    'Stadiums and arenas',
    'Landmarks and museums',
    'Cinema, theater and concerts',
    'Gambling',
    'Lottery',
    'Online bet',
  ],
  VIAGEM: ['Travel', 'Airport and airlines', 'Accomodation', 'Mileage programs', 'Bus tickets'],
  ASSINATURAS: [
    'Telecommunications',
    'Internet',
    'Mobile',
    'TV',
    'Digital services',
    'Gaming',
    'Video streaming',
    'Music streaming',
  ],
  EDUCACAO: ['Education', 'Online Courses', 'University', 'School', 'Kindergarten'],
  TARIFAS: [
    'Bank fees',
    'Account fees',
    'Wire transfer fees and ATM fees',
    'Credit card fees',
    'Late payment and overdraft costs',
    'Interests charged',
    'Taxes',
    'Income taxes',
    'Taxes on investments',
    'Tax on financial operations',
  ],
};
const EXPENSE_KEYS = new Map(
  Object.entries(EXPENSES).flatMap(([key, names]) =>
    names.map((name) => [name, key as CategoryKey] as const),
  ),
);
const INCOME_KEYS = new Map<string, CategoryKey>([
  ['Salary', 'SALARIO'],
  [YIELD_CATEGORY, 'INVESTIMENTOS'],
]);

/** Uma entrada sem categoria equivalente fica sem categoria; uma saída vai para Outros. */
export function suggestCategory(
  pluggyCategory: string | null,
  direction: 'IN' | 'OUT',
): CategoryKey | null {
  const name = pluggyCategory ?? '';

  return direction === 'IN'
    ? (INCOME_KEYS.get(name) ?? null)
    : (EXPENSE_KEYS.get(name) ?? 'OUTROS');
}
