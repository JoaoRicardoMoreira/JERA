'use client';

import { date, errorMessage, money } from '@/lib/api';
import { FormModal } from './FormModal';
import { useBankAction, useBankActivation } from './useBank';

export function BankActivationModal({ onClose }: { onClose(): void }) {
  const { data, error, refetch } = useBankActivation();
  const activate = useBankAction();

  async function submit(form: FormData) {
    const marked = form.getAll('bill').map((value) => String(value).split(':'));
    const idsOf = (kind: string) => marked.filter(([item]) => item === kind).map(([, id]) => id);

    await activate('/bank/activation', 'POST', {
      recurrenceIds: idsOf('RECURRENCE'),
      payableIds: idsOf('PAYABLE'),
    });
  }

  return (
    <FormModal
      eyebrow="Extrato"
      title="Ligar lançamentos automáticos"
      submitLabel="Ligar"
      busyLabel="Ligando..."
      submitDisabled={!data}
      onSubmit={submit}
      onClose={onClose}
    >
      {error && (
        <div className="error" role="alert">
          {errorMessage(error)}{' '}
          <button type="button" className="text-button" onClick={() => void refetch()}>
            Tentar de novo
          </button>
        </div>
      )}
      {!data && !error && <p className="modal-note">Procurando suas contas...</p>}
      {data && (
        <>
          <p className="modal-note">
            No cartão, cada compra conta no mês da fatura. Entram as faturas que vencem a partir de{' '}
            {date(data.startDate)}, mesmo com compras feitas antes. Se você já lançou uma dessas
            faturas direto em Despesas, exclua o lançamento para não contar duas vezes.
          </p>
          {data.bills.length > 0 && (
            <fieldset className="bank-options">
              <legend>
                Marque a fatura dos cartões que aparecem no Extrato. Ela deixa de contar, porque as
                compras vão entrar uma a uma. Se já foi paga, o lançamento dela também sai. Não
                marque a fatura de um cartão que não está conectado.
              </legend>
              {data.bills.map((bill) => (
                <label className="check-label" key={bill.id}>
                  <input
                    type="checkbox"
                    name="bill"
                    value={`${bill.kind}:${bill.id}`}
                    defaultChecked={bill.looksLikeInvoice}
                  />
                  <span>
                    {bill.description}
                    <small>
                      {money(bill.amount)} · {bill.kind === 'RECURRENCE' ? 'recorrente, ' : ''}
                      vence em {date(bill.dueDate)}
                      {bill.paid && ' · já paga'}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
    </FormModal>
  );
}
