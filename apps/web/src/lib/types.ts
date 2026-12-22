export type TransactionType = 'INCOME' | 'EXPENSE';
export type Gender = 'FEMALE' | 'MALE' | 'NON_BINARY' | 'OTHER' | 'PREFER_NOT_TO_SAY';
export interface UserProfile {
  id: string;
  name: string;
  email: string;
  birthDate: string | null;
  age: number | null;
  gender: Gender | null;
  phone: string | null;
  occupation: string | null;
  city: string | null;
  state: string | null;
  bio: string | null;
  roles: string[];
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}
export interface Category {
  id: string;
  name: string;
  type: TransactionType;
}
/** Registros ativos que usam a categoria. */
export interface CategoryUsage {
  transactions: number;
  recurrences: number;
  payables: number;
  budgets: number;
}
export interface Transaction {
  id: string;
  amount: string;
  type: TransactionType;
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  occurredAt: string;
  installmentNumber: number | null;
  totalInstallments: number | null;
  /** Dia da compra no cartão, quando o lançamento conta no mês da fatura. */
  purchasedAt: string | null;
}
export interface TransactionPage {
  items: Transaction[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
}
export interface TransactionTotals {
  total: string;
  count: number;
  categories: {
    categoryId: string | null;
    categoryName: string | null;
    total: string;
    count: number;
  }[];
}
export interface TransactionGroup {
  key: string;
  name: string;
  count: number;
  total: string;
  items: Transaction[];
}
export type BankProblem =
  'NEEDS_AUTHORIZATION' | 'ITEM_NOT_FOUND' | 'UPDATING' | 'PARTIAL' | 'UNAVAILABLE';
export interface BankAccount {
  id: string;
  type: 'BANK' | 'CREDIT';
  name: string;
  /** No cartão, o valor em aberto. */
  balance: string;
  reservedBalance: string;
  creditLimit: string | null;
  availableLimit: string | null;
  dueDate: string | null;
  dataUpdatedAt: string | null;
  /** `MISSING`: a conta não veio na última busca completa do banco. */
  problem: BankProblem | 'MISSING' | null;
}
export interface BankStatus {
  syncing: boolean;
  syncDue: boolean;
  lastSyncedAt: string | null;
  keys: 'OK' | 'EXPIRING' | 'EXPIRED' | 'REJECTED';
  keysExpireOn: string | null;
  accounts: BankAccount[];
  problems: { code: BankProblem; accountNames: string[] }[];
  entries: {
    startDate: string;
    active: boolean;
    /** O extrato chegou, mas os lançamentos não foram criados. */
    failed: boolean;
    pendingCount: number;
    /** Total que não conta até ter resposta. */
    heldTotal: string;
  };
}
export interface BankMovement {
  id: string;
  occurredAt: string;
  description: string;
  /** Negativo quando o dinheiro sai. */
  amount: string;
  status: 'PENDING' | 'POSTED';
  installmentNumber: number | null;
  totalInstallments: number | null;
  /** Nulo: ainda não foi avaliado ou é de antes do início. */
  outcome: 'COUNTED' | 'HELD' | 'IGNORED' | null;
  needsReview: boolean;
  reason: string | null;
  transactionId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  /** Ligado a uma conta, recorrência ou lançamento que já existia. */
  linked: boolean;
  /** Nome que a resposta ensina para os próximos; nulo quando não há o que ensinar. */
  merchantKey: string | null;
}
export type BankPendingMovement = BankMovement & { accountName: string };
export type BankDecisionAction = 'COUNT' | 'IGNORE' | 'LINK';
export interface BankBill {
  kind: 'PAYABLE' | 'RECURRENCE';
  id: string;
  description: string;
  amount: string;
  dueDate: string;
}
export interface BankActivation {
  startDate: string;
  bills: (BankBill & { looksLikeInvoice: boolean; paid: boolean })[];
}
export interface BankCommitments {
  months: { month: number; year: number; total: string }[];
  remainingTotal: string;
}
export interface BankMovementPage {
  items: BankMovement[];
  meta: TransactionPage['meta'];
  /** Do mês inteiro. No cartão, `received` são os estornos, sem os pagamentos de fatura. */
  totals: { received: string; spent: string };
}
export interface Summary {
  totalIncome: string;
  totalExpense: string;
  totalInvestment: string;
  totalGoalContribution: string;
  balance: string;
  transactionCount: number;
  goals: { totalGoalAmount: string; progressPercentage: number };
}
export interface Budget {
  id: string;
  categoryId: string;
  categoryName: string;
  amount: string;
  spentAmount: string;
  remainingAmount: string;
  progressPercentage: number;
  isExceeded: boolean;
}
export type FinancialGoalCategory = 'HOME' | 'TRAVEL' | 'CAR' | 'EMERGENCY_RESERVE' | 'OTHER';
export interface FinancialGoal {
  id: string;
  name: string;
  targetAmount: string;
  currentAmount: string;
  remainingAmount: string;
  progressPercentage: number;
  targetDate: string | null;
  estimatedCompletion: string | null;
  icon: string | null;
  category: FinancialGoalCategory;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  /** Investimentos do banco que a meta segue; vazio quando o valor é digitado. */
  bankSources: string[];
}
export interface FinancialGoalContribution {
  id: string;
  financialGoalId: string;
  amount: string;
  contributedAt: string;
  createdAt: string;
}
export interface Payable {
  id: string;
  recurrenceId: string | null;
  transactionId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  description: string;
  amount: string;
  competenceMonth: number;
  competenceYear: number;
  dueDate: string;
  status: 'PENDING' | 'PAID' | 'CANCELLED' | 'OVERDUE';
  origin: 'MANUAL' | 'RECURRENCE';
  paidAt: string | null;
  daysUntilDue: number;
}
export interface Recurrence {
  id: string;
  amount: string;
  type: TransactionType;
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  startDate: string;
  status: string;
}
export interface Charts {
  spendingByCategory: {
    categoryId: string | null;
    categoryName: string;
    amount: string;
    percentage: number;
  }[];
  goalsByCategory: Budget[];
}
export interface InvestmentContribution {
  id: string;
  amount: string;
  contributedAt: string;
  month: number;
  year: number;
  selicAnnualRatePercent: string | null;
  selicReferenceDate: string | null;
  monthlyEquivalentRatePercent: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface BankPosition {
  id: string;
  kind: string;
  name: string;
  institution: string;
  balance: string;
  investedAmount: string | null;
  rate: string | null;
  rateType: string | null;
  financialGoalId: string | null;
}
export interface InvestmentOverview {
  config: { taxaMensalPercent: string };
  contributions: InvestmentContribution[];
  currentContribution: InvestmentContribution | null;
  timeline: { key: string; label: string; aporte: string; patrimonio: string }[];
  totalAportado: string;
  patrimonioFinal: string;
  annualEquivalentPercent: number;
  bankPositions: BankPosition[];
  /** Aportes digitados: `counted` diz se somam no patrimônio. */
  manual: { counted: boolean; included: boolean; value: string };
}
export interface FinanceData {
  categories: Category[];
  transactions: Transaction[];
  summary: Summary;
  budgets: Budget[];
  financialGoals: FinancialGoal[];
  payables: Payable[];
  recurrences: Recurrence[];
  charts: Charts;
  investment: InvestmentOverview | null;
  previousSummary: Summary | null;
}

export interface SettlementOverview {
  stage: {
    key: string;
    label: string;
    points: number;
    progressPercentage: number;
    microMilestone: number;
    nextStageLabel: string | null;
    pointsToNextStage: number;
    assetKey: string;
  };
  atmosphere: {
    state: 'FAVORABLE' | 'SERENE' | 'ATTENTION';
    reason: string;
  };
  patrimony: string;
  patrimonyDelta: string;
  availableBalance: string;
  investmentValue: string;
  goalReserveValue: string;
  fenrirMessage: string;
  nextExpansion: string;
  districts: {
    key: string;
    label: string;
    description: string;
    points: number;
    level: number;
    progressPercentage: number;
  }[];
  journeys: {
    id: string;
    type: 'GROW_PATRIMONY' | 'SAVE_INCOME' | 'PAY_BILLS' | 'INVEST' | 'CONTRIBUTE_GOAL';
    unit: 'CURRENCY' | 'COUNT';
    title: string;
    description: string;
    baselineValue: string;
    targetValue: string;
    currentValue: string;
    progressPercentage: number;
    isPrimary: boolean;
    status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
    completedAt: string | null;
  }[];
  reconstructedAt: string;
}

export type CycleEventType = 'INCOME' | 'EXPENSE' | 'INVESTMENT' | 'GOAL';
export interface CycleOverview {
  map: {
    month: number;
    year: number;
    asOfDate: string;
    availableBalance: string;
    projectedBalance: string;
    projectedIncome: string;
    projectedExpense: string;
    totalInvestment: string;
    totalGoalContribution: string;
    lowestBalance: string;
    lowestBalanceDate: string;
    daysAtRisk: number;
    events: {
      id: string;
      type: CycleEventType;
      status: 'REALIZED' | 'PLANNED' | 'OVERDUE';
      date: string;
      day: number;
      title: string;
      categoryName: string | null;
      amount: string;
      balanceAfter: string;
    }[];
    points: {
      day: number;
      date: string;
      projectedBalance: string;
      realizedBalance: string | null;
      income: string;
      expense: string;
    }[];
  };
  closing: {
    available: boolean;
    reviewedAt: string | null;
    realizedIncome: string;
    realizedExpense: string;
    investedAmount: string;
    goalContributionAmount: string;
    endingBalance: string;
    balanceDelta: string;
    savingsRate: number;
    budgetCount: number;
    respectedBudgetCount: number;
    completedGoals: number;
    completedJourneys: number;
    achievements: string[];
    message: string;
  };
}
