'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BankAutoSync } from './BankAutoSync';
import { FinanceProvider, useFinance } from './FinanceProvider';
import { Icon } from './Icon';
import { MobileNav } from './MobileNav';
import { useBankStatus } from './useBank';
import { session } from '@/lib/api';
import { createQueryClient } from '@/lib/query';

const links = [
  ['/assentamento', 'nordicSettlement', 'Meu Assentamento', 'ᛟ'],
  ['/dashboard', 'nordicDashboard', 'Dashboard', 'ᚨ'],
  ['/ciclo', 'nordicCycle', 'Meu Ciclo', 'ᛃ'],
  ['/rendas', 'nordicIncome', 'Receitas', 'ᚠ'],
  ['/gastos', 'nordicExpense', 'Despesas', 'ᚾ'],
  ['/extrato', 'nordicWealth', 'Extrato', 'ᛖ'],
  ['/investimentos', 'nordicInvestment', 'Investimentos', 'ᛒ'],
  ['/metas', 'nordicGoals', 'Metas', 'ᛏ'],
  ['/orcamentos', 'nordicBudget', 'Orçamentos', 'ᛟ'],
  ['/recorrentes', 'nordicRepeat', 'Recorrências', 'ᛃ'],
  ['/categorias', 'nordicSettings', 'Categorias', 'ᚷ'],
] as const;
const navigationLinks = [links[1], links[0], links[2], ...links.slice(3)];

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [queryClient] = useState(createQueryClient);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    if (!session.get()) {
      router.replace('/login');
      return;
    }
    setSessionReady(true);
  }, [router]);

  if (!sessionReady) return <div className="app-boot" aria-label="Carregando" />;

  return (
    <QueryClientProvider client={queryClient}>
      <BankAutoSync />
      <FinanceProvider>
        <div className="shell">
          <button
            className={`mobile-menu icon-button ${open ? 'open' : ''}`}
            aria-label={open ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setOpen(!open)}
          >
            <Icon name="menu" />
          </button>
          <Link href="/dashboard" className="mobile-brand" aria-label="Ir para o Dashboard">
            <Image src="/brand/jera-mark-reference.png" alt="" width={28} height={28} priority />
            <span>Jera</span>
          </Link>
          {open && (
            <button
              className="sidebar-backdrop"
              aria-label="Fechar menu"
              onClick={() => setOpen(false)}
            />
          )}
          <aside className={open ? 'sidebar open' : 'sidebar'}>
            <div className="sidebar-rune-rail" aria-hidden="true">
              <span>ᚠ</span>
              <span>ᛃ</span>
              <span>ᛉ</span>
              <span>ᛟ</span>
            </div>
            <div className="brand">
              <span className="brand-mark">
                <Image
                  src="/brand/jera-mark-reference.png"
                  alt=""
                  width={36}
                  height={36}
                  priority
                />
              </span>
              <div>
                <b>Jera</b>
                <small>Jornada financeira</small>
              </div>
            </div>
            <div className="sidebar-section-title" aria-hidden="true">
              <span>ᛃ</span>
              <small>Rotas da jornada</small>
            </div>
            <nav aria-label="Navegação principal">
              <NavigationLinks path={path} onNavigate={() => setOpen(false)} />
            </nav>
            <div className="sidebar-foot">
              <div className="journey-mark">
                <span className="journey-rune">ᛃ</span>
                <div>
                  <small>Runa Jera</small>
                  <p>
                    Cada ciclo cultivado
                    <br />
                    prepara a próxima colheita.
                  </p>
                </div>
              </div>
            </div>
          </aside>
          <ShellMain>{children}</ShellMain>
          <MobileNav />
        </div>
      </FinanceProvider>
    </QueryClientProvider>
  );
}

function NavigationLinks({ path, onNavigate }: { path: string; onNavigate(): void }) {
  const { status: bank } = useBankStatus();
  const pending = bank?.entries.pendingCount ?? 0;

  return navigationLinks
    .filter(([href]) => href !== '/extrato' || bank)
    .map(([href, icon, label, rune]) => (
      <Link key={href} href={href} onClick={onNavigate} className={path === href ? 'active' : ''}>
        <span className="sidebar-nav-icon">
          <Icon name={icon} size={19} />
        </span>
        <span>{label}</span>
        {href === '/extrato' && pending > 0 && (
          <span className="sidebar-nav-count" aria-label={`${pending} para resolver`}>
            {pending}
          </span>
        )}
        <i aria-hidden="true">{rune}</i>
      </Link>
    ));
}

function ShellMain({ children }: { children: React.ReactNode }) {
  const { stale } = useFinance();

  return (
    <main className="shell-main" aria-busy={stale} data-stale={stale || undefined}>
      {children}
    </main>
  );
}
