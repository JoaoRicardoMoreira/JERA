'use client';

import { FormEvent, useId, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Modal } from './Modal';

export function FormModal({
  eyebrow,
  title,
  className = '',
  submitLabel,
  busyLabel = 'Salvando...',
  submitClassName = 'button primary',
  submitDisabled = false,
  onSubmit,
  onClose,
  footer,
  children,
}: {
  eyebrow: string;
  title: string;
  className?: string;
  submitLabel: string;
  busyLabel?: string;
  submitClassName?: string;
  submitDisabled?: boolean;
  /** Se rejeitar, a janela continua aberta e mostra o erro. */
  onSubmit(form: FormData): Promise<void>;
  onClose(): void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleId = useId();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // O estado só muda no próximo render; a ref barra um segundo clique imediato.
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await onSubmit(new FormData(event.currentTarget));
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose} locked={busy}>
      <form className={`modal ${className}`} onSubmit={submit} aria-busy={busy}>
        <button
          type="button"
          className="close"
          aria-label="Fechar"
          onClick={onClose}
          disabled={busy}
        >
          ×
        </button>
        <span className="eyebrow">{eyebrow}</span>
        <h2 id={titleId}>{title}</h2>
        {children}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button className={submitClassName} disabled={busy || submitDisabled}>
          {busy ? busyLabel : submitLabel}
        </button>
        {footer}
      </form>
    </Modal>
  );
}
