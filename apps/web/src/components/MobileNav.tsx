'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Icon } from './Icon';
import { TransactionModal } from './TransactionModal';

const before = [
  ['/dashboard', 'nordicDashboard', 'Painel'],
  ['/ciclo', 'nordicCycle', 'Ciclo'],
] as const;
const after = [
  ['/rendas', 'nordicIncome', 'Receitas'],
  ['/gastos', 'nordicExpense', 'Despesas'],
] as const;

export function MobileNav() {
  const path = usePathname();
  const [adding, setAdding] = useState(false);
  const renderLink = ([href, icon, label]: (typeof before)[number] | (typeof after)[number]) => (
    <Link href={href} key={href} aria-current={path === href ? 'page' : undefined}>
      <Icon name={icon} size={20} />
      <span>{label}</span>
    </Link>
  );

  return (
    <>
      <nav className="mobile-nav" aria-label="Atalhos">
        {before.map(renderLink)}
        <button type="button" aria-label="Novo lançamento" onClick={() => setAdding(true)}>
          <Icon name="plus" size={24} />
        </button>
        {after.map(renderLink)}
      </nav>
      {adding && <TransactionModal onClose={() => setAdding(false)} />}
    </>
  );
}
