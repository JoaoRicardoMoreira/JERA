'use client';

import { useEffect, useRef, useState } from 'react';
import { money } from '@/lib/api';

const MAX_DIGITS = 12;

/** Campo em reais: os dígitos entram pelos centavos, como nos apps de banco. */
export function MoneyInput({
  name,
  defaultValue,
  max,
  autoFocus = false,
}: {
  name: string;
  defaultValue?: string | number;
  max?: string | number;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [cents, setCents] = useState(() => Math.round(Number(defaultValue ?? 0) * 100));
  const maxCents = max === undefined ? Infinity : Math.round(Number(max) * 100);

  useEffect(() => {
    ref.current?.setCustomValidity(
      cents > maxCents ? `O valor máximo é ${money(maxCents / 100)}.` : '',
    );
  }, [cents, maxCents]);

  return (
    <>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="R$ 0,00"
        value={cents ? money(cents / 100) : ''}
        onChange={(event) =>
          setCents(Number(event.target.value.replace(/\D/g, '').slice(0, MAX_DIGITS)))
        }
        data-autofocus={autoFocus || undefined}
        required
      />
      <input type="hidden" name={name} value={(cents / 100).toFixed(2)} />
    </>
  );
}
