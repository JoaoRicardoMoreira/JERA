'use client';
import { useState } from 'react';
import { FormModal } from './FormModal';
import { Icon } from './Icon';
import { MoneyInput } from './MoneyInput';
import { useFinance } from './FinanceProvider';
import { today } from '@/lib/api';
import type { Transaction, TransactionType } from '@/lib/types';

export function TransactionModal({
  type: fixedType,
  onClose,
  transaction,
}: {
  /** Sem tipo definido, a janela permite escolher entre despesa e receita. */
  type?: TransactionType;
  onClose(): void;
  transaction?: Transaction | null;
}) {
  const { data, createTransaction, updateTransaction } = useFinance();
  const [chosenType, setChosenType] = useState<TransactionType>('EXPENSE');
  const type = fixedType ?? chosenType;
  const income = type === 'INCOME';
  const editing = Boolean(transaction);

  async function submit(form: FormData) {
    const input = {
      description: String(form.get('description')),
      amount: Number(form.get('amount')),
      categoryId: String(form.get('categoryId') || ''),
      occurredAt: String(form.get('occurredAt')),
    };
    if (transaction) await updateTransaction(transaction.id, input);
    else await createTransaction(type, input);
  }

  return (
    <FormModal
      eyebrow={editing ? 'Editar lançamento' : 'Novo lançamento'}
      title={`${editing ? 'Editar' : 'Nova'} ${income ? 'Receita' : 'Despesa'}`}
      submitLabel={editing ? 'Salvar alterações' : 'Salvar'}
      submitClassName={income ? 'button primary' : 'button danger'}
      onSubmit={submit}
      onClose={onClose}
    >
      {!fixedType && (
        <div className="transaction-type-picker">
          <button
            type="button"
            aria-pressed={!income}
            className={income ? '' : 'active expense-type'}
            onClick={() => setChosenType('EXPENSE')}
          >
            <Icon name="nordicExpense" size={19} />
            Despesa
          </button>
          <button
            type="button"
            aria-pressed={income}
            className={income ? 'active income-type' : ''}
            onClick={() => setChosenType('INCOME')}
          >
            <Icon name="nordicIncome" size={19} />
            Receita
          </button>
        </div>
      )}
      <div className="form-grid">
        <label>
          Valor
          <MoneyInput name="amount" defaultValue={transaction?.amount} autoFocus />
        </label>
        <label>
          Data
          <input
            name="occurredAt"
            type="date"
            defaultValue={transaction?.occurredAt.slice(0, 10) ?? today()}
            required
          />
        </label>
      </div>
      <label>
        Descrição
        <input name="description" defaultValue={transaction?.description ?? ''} required />
      </label>
      <label>
        Categoria
        <select name="categoryId" key={type} defaultValue={transaction?.categoryId ?? ''}>
          <option value="">Sem categoria</option>
          {data.categories
            .filter((category) => category.type === type)
            .map((category) => (
              <option value={category.id} key={category.id}>
                {category.name}
              </option>
            ))}
        </select>
      </label>
    </FormModal>
  );
}
