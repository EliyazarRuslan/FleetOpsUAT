'use client';

import { useEffect, useState } from 'react';

/**
 * Trailing-edge debounce. Keeps the plate suggest query off every keystroke
 * without the caller having to juggle timer refs.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}
