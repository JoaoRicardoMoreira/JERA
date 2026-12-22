import type { ReactNode } from 'react';
import { date } from '@/lib/api';
import type { BankProblem, BankStatus } from '@/lib/types';

const names = new Intl.ListFormat('pt-BR');

function problemText(code: BankProblem, accountNames: string[]): ReactNode {
  const accounts = accountNames.length ? names.format(accountNames) : 'seu banco';

  switch (code) {
    case 'NEEDS_AUTHORIZATION':
      return (
        <>
          A conexão com {accounts} precisa ser autorizada de novo no{' '}
          <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">
            Meu Pluggy
          </a>
          .
        </>
      );
    case 'ITEM_NOT_FOUND':
      return 'Um banco configurado não foi encontrado na Pluggy. Confira o código em PLUGGY_ITEM_IDS.';
    case 'PARTIAL':
      return `O banco não entregou todos os dados de ${accounts}. Podem faltar movimentos.`;
    default:
      return `Não foi possível atualizar ${accounts} agora. Mostrando os dados anteriores.`;
  }
}

function keysText({ keys, keysExpireOn }: BankStatus): string | null {
  if (keys === 'OK') return null;
  return keys === 'EXPIRING' && keysExpireOn
    ? `A chave da Pluggy vence em ${date(keysExpireOn)}. Gere uma nova e atualize no Render.`
    : 'A chave da Pluggy venceu ou foi recusada. Gere uma nova, atualize no Render e toque em Atualizar.';
}

export function BankWarnings({ status }: { status: BankStatus }) {
  const keys = keysText(status);

  return (
    <div className="bank-warnings" role="status">
      {keys && <p>{keys}</p>}
      {status.entries.failed && (
        <p>O extrato chegou, mas os lançamentos não foram criados. Toque em Atualizar.</p>
      )}
      {status.problems.map(({ code, accountNames }) => (
        <p key={code}>{problemText(code, accountNames)}</p>
      ))}
    </div>
  );
}
