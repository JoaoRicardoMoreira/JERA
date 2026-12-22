/** Só os campos da Pluggy que o Jera lê. */
export interface PluggyItem {
  status: string;
  executionStatus?: string | null;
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

interface PluggyParty {
  documentNumber?: { value?: string | null } | null;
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
  } | null;
}
