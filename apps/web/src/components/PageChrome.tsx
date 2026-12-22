'use client';

import Link from 'next/link';
import { Icon } from './Icon';
import { useFinance } from './FinanceProvider';
import { PeriodPicker } from './PeriodPicker';
import { UserAvatar } from './UserAvatar';
import { useProfile } from './useProfile';
import { session } from '@/lib/api';

export function PageChrome({
  title,
  subtitle,
  action,
  showPeriodControls = true,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  showPeriodControls?: boolean;
}) {
  const { loading, error, valuesVisible, toggleValues, data } = useFinance();
  const user = useProfile().data ?? session.get()?.user;
  const firstName = user?.name?.split(' ')[0] || 'viajante';
  const notifications = data.payables.filter(
    (item) => item.status === 'OVERDUE' || (item.status === 'PENDING' && item.daysUntilDue <= 3),
  ).length;

  return (
    <>
      <header className={`page-header ${title ? '' : 'dashboard-page-header'}`}>
        <div className="header-copy">
          {title ? (
            <small>{title}</small>
          ) : (
            <div className="dashboard-welcome">
              <span className="welcome-rune" aria-hidden="true">
                ᛃ
              </span>
              <div>
                <small>Bem-vindo à sua jornada</small>
                <strong>Olá, {firstName}</strong>
              </div>
            </div>
          )}
          <p>
            {subtitle || 'Cultive boas escolhas hoje. O próximo horizonte nasce a cada novo ciclo.'}
          </p>
        </div>
        <div className="header-actions">
          {showPeriodControls && <PeriodPicker />}
          <div className="header-primary-actions">
            <button
              className="icon-button"
              onClick={toggleValues}
              title={valuesVisible ? 'Ocultar valores' : 'Mostrar valores'}
              aria-label={valuesVisible ? 'Ocultar valores' : 'Mostrar valores'}
            >
              <Icon name={valuesVisible ? 'eye' : 'eyeOff'} />
            </button>
            <button
              className="icon-button notification"
              title="Notificações"
              aria-label={`${notifications} notificações`}
            >
              <Icon name="bell" />
              {notifications > 0 && <b>{notifications}</b>}
            </button>
            <Link
              href="/perfil"
              className="avatar"
              title={user?.name || 'Perfil'}
              aria-label="Perfil"
            >
              <UserAvatar name={user?.name} gender={user?.gender} />
            </Link>
          </div>
          {action && <div className="quick-actions">{action}</div>}
        </div>
      </header>
      {loading && <div className="loading" />}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
