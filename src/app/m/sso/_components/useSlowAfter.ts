'use client';

import { useEffect, useState } from 'react';

/** Wait this long before offering a retry on a still-running sign-in. */
export const SSO_SLOW_MS = 12_000;

/**
 * True once `key` has been running for `ms` without changing. A new key (a
 * retry) starts the clock again.
 */
export function useSlowAfter(key: number, active: boolean, ms: number = SSO_SLOW_MS): boolean {
  const [slowKey, setSlowKey] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setSlowKey(key), ms);
    return () => clearTimeout(timer);
  }, [key, active, ms]);
  return active && slowKey === key;
}
