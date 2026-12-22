'use client';

import { useEffect, useRef } from 'react';

/** Janela modal nativa: o navegador cuida do foco, da camada e do conteúdo inerte ao fundo. */
export function Modal({
  labelledBy,
  onClose,
  locked = false,
  overlayClassName = '',
  children,
}: {
  labelledBy: string;
  onClose(): void;
  /** Impede o fechamento enquanto uma gravação está em andamento. */
  locked?: boolean;
  overlayClassName?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  function requestClose() {
    if (!locked) onClose();
  }

  return (
    <dialog
      ref={ref}
      className="modal-dialog"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        requestClose();
      }}
    >
      <div
        className={`overlay ${overlayClassName}`}
        onMouseDown={(event) => event.target === event.currentTarget && requestClose()}
      >
        {children}
      </div>
    </dialog>
  );
}
