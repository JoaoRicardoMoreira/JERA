/** Só os campos da Pluggy que o Jera lê. */
export interface PluggyItem {
  status: string;
  executionStatus?: string | null;
  lastUpdatedAt?: string | null;
  /** Presente quando o banco entregou só parte dos dados. */
  statusDetail?: {
    accounts?: PluggyProductStatus | null;
    creditCards?: PluggyProductStatus | null;
    transactions?: PluggyProductStatus | null;
    investments?: PluggyProductStatus | null;
  } | null;
}

export interface PluggyProductStatus {
  isUpdated?: boolean;
  lastUpdatedAt?: string | null;
}

export interface PluggyAccount {
  id: string;
  type: 'BANK' | 'CREDIT';
  name: string;
  marketingName?: string | null;
  balance: number;
  taxNumber?: string | null;
  bankData?: {
    reservedBalances?: PluggyReserve[] | null;
  } | null;
  creditData?: {
    creditLimit?: number | null;
    availableCreditLimit?: number | null;
    balanceDueDate?: string | null;
  } | null;
}

/** Cofrinho dentro da conta. Não consta na documentação da Pluggy, então qualquer campo pode faltar. */
export interface PluggyReserve {
  name?: string | null;
  availableAmounts?:
    | {
        amount: number;
        remuneration?: {
          indexer?: string | null;
          postFixedIndexerPercentage?: number | null;
        } | null;
      }[]
    | null;
}

export interface PluggyInvestment {
  id: string;
  name?: string | null;
  type: string;
  subtype?: string | null;
  code?: string | null;
  isin?: string | null;
  currencyCode?: string | null;
  balance: number;
  amountOriginal?: number | null;
  rate?: number | null;
  rateType?: string | null;
  status?: string | null;
}

export interface PluggyParty {
  documentNumber?: { value?: string | null; type?: string | null } | null;
}

export interface PluggyTransaction {
  id: string;
  date: string;
  description: string;
  amount: number;
  amountInAccountCurrency?: number | null;
  type: 'CREDIT' | 'DEBIT';
  status?: string | null;
  category?: string | null;
  operationType?: string | null;
  paymentData?: { payer?: PluggyParty | null; receiver?: PluggyParty | null } | null;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    purchaseDate?: string | null;
    /** Mês da fatura (AAAA-MM). Não consta na documentação da Pluggy, então pode faltar. */
    billForecastDate?: string | null;
  } | null;
}
