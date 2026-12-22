'use client';

import { useState } from 'react';
import { date, errorMessage, money } from '@/lib/api';
import type { BankDecisionAction, BankMovement } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { FormModal } from './FormModal';
import { useBankAction, useBankBills } from './useBank';

export interface BankDecisionTarget {
  movement: BankMovement;
  /** O que já vem escolhido; vazio quando a janela só mostra as opções. */
  action?: BankDecisionAction;
}

function countLabel(income: boolean, linked: boolean): string {
  if (linked) return income ? 'É outra renda, separada' : 'É outro gasto, separado';
  return income ? 'É renda' : 'É gasto';
}

export function BankDecisionModal({
  movement,
  action: initialAction,
  onClose,
}: BankDecisionTarget & { onClose(): void }) {
  const { data, valuesVisible } = useFinance();
  const [action, setAction] = useState(initialAction);
  const bills = useBankBills(movement.id, action === 'LINK');
  const decide = useBankAction();
  const showMoney = (value: string | number) => (valuesVisible ? money(value) : 'R$ ••••••');
  const income = Number(movement.amount) > 0;
  const options: [BankDecisionAction, string][] = [
    ['COUNT', countLabel(income, movement.linked)],
    ['IGNORE', 'Não conta'],
    ['LINK', income ? 'É uma receita prevista' : 'É uma conta prevista'],
  ];

  async function submit(form: FormData) {
    const [billKind, billId] = String(form.get('bill') ?? '').split(':');

    await decide(`/bank/movements/${movement.id}/decision`, 'PATCH', {
      action,
      categoryId: form.get('categoryId') || undefined,
      billKind: billKind || undefined,
      billId,
      onlyOnce: !form.has('always'),
    });
  }

  return (
    <FormModal
      eyebrow="Movimento do banco"
      title={movement.description}
      submitLabel="Salvar"
      submitDisabled={!action || (action === 'LINK' && !bills.data?.length)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="modal-note">
        {showMoney(Math.abs(Number(movement.amount)))} em {date(movement.occurredAt)}.
        {movement.linked &&
          ` Já está ligado a uma conta ou lançamento seu. Para mudar só a categoria, edite em ${income ? 'Receitas' : 'Despesas'}.`}
      </p>
      <fieldset className="bank-options">
        <legend>O que é este movimento?</legend>
        {options.map(([value, label]) => (
          <label className="check-label" key={value}>
            <input
              type="radio"
              name="action"
              value={value}
              checked={action === value}
              onChange={() => setAction(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {action === 'COUNT' && (
        <label>
          Categoria
          <select name="categoryId" defaultValue={movement.categoryId ?? ''}>
            {!movement.categoryId && (
              <option value="">
                {movement.outcome === 'COUNTED' ? 'Sem categoria' : 'Escolher automaticamente'}
              </option>
            )}
            {data.categories
              .filter((category) => category.type === (income ? 'INCOME' : 'EXPENSE'))
              .map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {action === 'LINK' && bills.isPending && <p className="modal-note">Procurando contas...</p>}
      {action === 'LINK' && bills.error && (
        <div className="error" role="alert">
          {errorMessage(bills.error)}
        </div>
      )}
      {action === 'LINK' && bills.data?.length === 0 && (
        <p className="modal-note">Nada em aberto perto desta data.</p>
      )}
      {action === 'LINK' && Boolean(bills.data?.length) && (
        <label>
          Qual?
          <select name="bill">
            {bills.data?.map((bill) => (
              <option value={`${bill.kind}:${bill.id}`} key={bill.id}>
                {bill.description} · {showMoney(bill.amount)} · {date(bill.dueDate)}
              </option>
            ))}
          </select>
        </label>
      )}
      {movement.merchantKey && action && (
        <label className="check-label">
          {/* Deixar de contar sem avisar é o erro caro: fora das pendências, a pessoa precisa marcar. */}
          <input
            key={action}
            type="checkbox"
            name="always"
            defaultChecked={action !== 'IGNORE' || movement.needsReview}
          />
          Fazer isso sempre com “{movement.merchantKey}”
        </label>
      )}
    </FormModal>
  );
}
