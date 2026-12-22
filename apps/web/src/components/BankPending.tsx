'use client';

import { errorMessage, money } from '@/lib/api';
import type { BankMovement, BankStatus } from '@/lib/types';
import type { BankDecisionTarget } from './BankDecisionModal';
import { useFinance } from './FinanceProvider';
import { bankDay, useBankPending } from './useBank';

function doubt({ reason, amount }: BankMovement): string {
  const income = Number(amount) > 0;

  switch (reason) {
    case 'CARD_UNMATCHED':
      return 'Parece pagamento de cartão. Se o cartão está no Extrato, espere a próxima atualização.';
    case 'REFUND':
      return 'Parece um estorno, mas a compra não foi encontrada.';
    case 'LINK_DOUBT':
      return 'Pode ser algo que você já cadastrou.';
    case 'PERSON':
      return income ? 'Veio de uma pessoa. É renda?' : 'Foi para uma pessoa. Já conta como gasto.';
    default:
      return 'Não estava prevista. Já conta como renda.';
  }
}

export function BankPending({
  entries,
  onDecide,
}: {
  entries: BankStatus['entries'];
  onDecide(target: BankDecisionTarget): void;
}) {
  const { valuesVisible } = useFinance();
  const pending = useBankPending();
  const showMoney = (value: string | number) => (valuesVisible ? money(value) : 'R$ ••••••');

  return (
    <section>
      <div className="transactions-list-heading">
        <div>
          <span className="eyebrow">Lançamentos automáticos</span>
          <h2>{entries.pendingCount} para resolver</h2>
        </div>
        {Number(entries.heldTotal) > 0 && (
          <span>{showMoney(entries.heldTotal)} fora dos totais</span>
        )}
      </div>
      {pending.error && (
        <div className="error" role="alert">
          {errorMessage(pending.error)}{' '}
          <button className="text-button" onClick={() => void pending.refetch()}>
            Tentar de novo
          </button>
        </div>
      )}
      {pending.isPending && <p className="list-message">Carregando...</p>}
      {Boolean(pending.data?.length) && (
        <ul className="bank-movements">
          {pending.data?.map((movement) => {
            const income = Number(movement.amount) > 0;

            return (
              <li key={movement.id}>
                <time dateTime={movement.occurredAt}>{bankDay(movement.occurredAt)}</time>
                <strong>{movement.description}</strong>
                <span className={`bank-amount ${income ? 'income' : ''}`}>
                  {income ? '+' : '-'} {showMoney(Math.abs(Number(movement.amount)))}
                </span>
                <div className="bank-question">
                  <p>
                    {movement.accountName} · {doubt(movement)}
                  </p>
                  <button
                    className="button secondary"
                    onClick={() => onDecide({ movement, action: 'COUNT' })}
                  >
                    {income ? 'É renda' : 'É gasto'}
                  </button>
                  <button
                    className="button secondary"
                    onClick={() => onDecide({ movement, action: 'IGNORE' })}
                  >
                    Não conta
                  </button>
                  <button
                    className="button secondary"
                    onClick={() => onDecide({ movement, action: 'LINK' })}
                  >
                    {income ? 'É a receita...' : 'É a conta...'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
