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
    reservedBalances?: { availableAmounts?: { amount: number }[] | null }[] | null;
  } | null;
  creditData?: {
    creditLimit?: number | null;
    availableCreditLimit?: number | null;
    balanceDueDate?: string | null;
  } | null;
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
