'use client';

import { useState } from 'react';
import type { PreopenConflict } from '@/lib/preopen/guard';
import { PreOpenRequiredError } from '@/lib/preopen/holdClient';

interface Pending {
  conflict: PreopenConflict;
  retry: (reason: string) => void;
}

export interface PreOpenDialogState {
  conflict: PreopenConflict;
  onOverride: (reason: string) => void;
  onClose: () => void;
}

/**
 * Turns a pre-open guard 409 into the override dialog. `catchPreOpen(err, retry)`
 * returns true when it took the error (the screen should not toast it);
 * `dialog` is the props for <PreOpenDialog>, or null when closed.
 */
export function usePreOpenOverride(): {
  catchPreOpen: (error: unknown, retry: (reason: string) => void) => boolean;
  dialog: PreOpenDialogState | null;
} {
  const [pending, setPending] = useState<Pending | null>(null);

  const catchPreOpen = (error: unknown, retry: (reason: string) => void): boolean => {
    if (!(error instanceof PreOpenRequiredError)) return false;
    setPending({ conflict: error.conflict, retry });
    return true;
  };

  const dialog = pending && {
    conflict: pending.conflict,
    onOverride: (reason: string) => {
      setPending(null);
      pending.retry(reason);
    },
    onClose: () => setPending(null),
  };

  return { catchPreOpen, dialog };
}
