'use client';

import { useState } from 'react';
import { plainErrorMessage } from '@/components/ui/errorMessage';

/**
 * One write at a time for a drawer tab: tracks which action is busy, keeps
 * the server's message (IncidentApiError carries it verbatim) for the user,
 * and refetches the drawer after a successful write.
 */
export function useTabWrite(refresh: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, write: () => Promise<unknown>): Promise<boolean> {
    setBusy(key);
    setError(null);
    try {
      await write();
      await refresh();
      return true;
    } catch (err) {
      setError(plainErrorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  return { busy, error, run, clearError: () => setError(null) };
}
