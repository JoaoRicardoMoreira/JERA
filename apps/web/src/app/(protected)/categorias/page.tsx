'use client';

import { useState } from 'react';
import { CategoryDeleteModal, CategoryFormModal } from '@/components/CategoryModals';
import { useFinance } from '@/components/FinanceProvider';
import { PageChrome } from '@/components/PageChrome';
import type { Category } from '@/lib/types';

const sections = [
  { type: 'EXPENSE', title: 'Despesas', empty: 'Nenhuma categoria de despesa' },
  { type: 'INCOME', title: 'Receitas', empty: 'Nenhuma categoria de receita' },
] as const;

type Dialog = { kind: 'form'; category?: Category } | { kind: 'delete'; category: Category };

export default function CategoriesPage() {
  const { data, stale } = useFinance();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);

  return (
    <>
      <PageChrome
        title="Categorias"
        subtitle="Organize seus lançamentos do jeito que faz sentido para você."
        showPeriodControls={false}
        action={
          <button className="button primary" onClick={() => setDialog({ kind: 'form' })}>
            + Nova categoria
          </button>
        }
      />
      <section className="content categories-page">
        {sections.map(({ type, title, empty }) => {
          const categories = data.categories.filter((category) => category.type === type);

          return (
            <section key={type} aria-labelledby={`categorias-${type}`}>
              <h2 id={`categorias-${type}`}>{title}</h2>
              <ul className="category-list">
                {categories.map((category) => (
                  <li key={category.id}>
                    <strong>{category.name}</strong>
                    <div className="table-actions">
                      <button
                        className="text-button"
                        aria-label={`Renomear ${category.name}`}
                        onClick={() => setDialog({ kind: 'form', category })}
                      >
                        Renomear
                      </button>
                      <button
                        className="text-button delete"
                        aria-label={`Excluir ${category.name}`}
                        onClick={() => setDialog({ kind: 'delete', category })}
                      >
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
                {!categories.length && !stale && <li className="empty">{empty}</li>}
              </ul>
            </section>
          );
        })}
      </section>
      {dialog?.kind === 'form' && <CategoryFormModal category={dialog.category} onClose={close} />}
      {dialog?.kind === 'delete' && (
        <CategoryDeleteModal category={dialog.category} onClose={close} />
      )}
    </>
  );
}
