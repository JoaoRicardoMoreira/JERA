'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { Category, CategoryUsage, TransactionType } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { FormModal } from './FormModal';

const typeLabel = (type: TransactionType) => (type === 'EXPENSE' ? 'despesa' : 'receita');

export function CategoryFormModal({
  category,
  onClose,
}: {
  /** Sem categoria, a janela cria uma nova. */
  category?: Category;
  onClose(): void;
}) {
  const { createCategory, renameCategory } = useFinance();

  async function submit(form: FormData) {
    const name = String(form.get('name'));
    if (category) await renameCategory(category.id, name);
    else await createCategory({ name, type: form.get('type') as TransactionType });
  }

  return (
    <FormModal
      eyebrow="Categorias"
      title={category ? 'Renomear categoria' : 'Nova categoria'}
      submitLabel="Salvar"
      onSubmit={submit}
      onClose={onClose}
    >
      <label>
        Nome
        <input name="name" defaultValue={category?.name} maxLength={80} data-autofocus required />
      </label>
      {!category && (
        <label>
          Tipo
          <select name="type" defaultValue="EXPENSE">
            <option value="EXPENSE">Despesa</option>
            <option value="INCOME">Receita</option>
          </select>
        </label>
      )}
    </FormModal>
  );
}

function describeUsage(usage: CategoryUsage) {
  const parts = (
    [
      [usage.transactions, 'lançamento', 'lançamentos'],
      [usage.recurrences, 'recorrência', 'recorrências'],
      [usage.payables, 'conta a pagar', 'contas a pagar'],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
  const total = usage.transactions + usage.recurrences + usage.payables;

  return {
    total,
    text: `${new Intl.ListFormat('pt-BR').format(parts)} ${total === 1 ? 'vai' : 'vão'} para:`,
  };
}

export function CategoryDeleteModal({
  category,
  onClose,
}: {
  category: Category;
  onClose(): void;
}) {
  const { data, deleteCategory } = useFinance();
  const [replacementId, setReplacementId] = useState('');
  // Fora do prefixo "finance": a própria exclusão não deve reconsultar a categoria removida.
  const usage = useQuery({
    queryKey: ['category-usage', category.id],
    queryFn: ({ signal }) => api<CategoryUsage>(`/categories/${category.id}/usage`, { signal }),
    staleTime: 0,
    gcTime: 0,
  });
  const replacements = data.categories.filter(
    (other) => other.type === category.type && other.id !== category.id,
  );
  const inUse = usage.data ? describeUsage(usage.data) : null;
  const needsReplacement = Boolean(inUse?.total);

  return (
    <FormModal
      eyebrow="Categorias"
      title={`Excluir “${category.name}”`}
      submitLabel="Excluir categoria"
      busyLabel="Excluindo..."
      submitClassName="button danger"
      submitDisabled={!usage.data || (needsReplacement && !replacementId)}
      onSubmit={() => deleteCategory(category.id, replacementId || undefined)}
      onClose={onClose}
    >
      {usage.isPending && <p className="modal-note">Verificando onde ela é usada...</p>}
      {usage.error && (
        <div className="error" role="alert">
          {errorMessage(usage.error)}
        </div>
      )}
      {inUse && !needsReplacement && (
        <p className="modal-note">Esta categoria não tem lançamentos.</p>
      )}
      {inUse && needsReplacement && !replacements.length && (
        <p className="modal-note">
          Crie outra categoria de {typeLabel(category.type)} antes de excluir esta.
        </p>
      )}
      {inUse && needsReplacement && replacements.length > 0 && (
        <label>
          {inUse.text}
          <select
            value={replacementId}
            onChange={(event) => setReplacementId(event.target.value)}
            required
          >
            <option value="">Escolha uma categoria</option>
            {replacements.map((other) => (
              <option value={other.id} key={other.id}>
                {other.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {Boolean(usage.data?.budgets) && (
        <p className="modal-note">Os orçamentos desta categoria serão removidos.</p>
      )}
    </FormModal>
  );
}
