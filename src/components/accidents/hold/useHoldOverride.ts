'use client';

import { useState } from 'react';
import type { HoldConflict } from '@/lib/accidents/bookingHold';
import { AccidentHoldError } from '@/lib/accidents/holdClient';

interface Pending {
  conflict: HoldConflict;
  retry: (reason: string) => void;
}

export interface HoldDialogState {
  conflict: HoldConflict;
  onOverride: (reason: string) => void;
  onClose: () => void;
}

/**
 * Turns a booking-guard 409 into the override dialog. `catchHold(err, retry)`
 * returns true when it took the error (the screen should not toast it);
 * `dialog` is the props for <AccidentHoldDialog>, or null when closed.
 */
export function useHoldOverride(): {
  catchHold: (error: unknown, retry: (reason: string) => void) => boolean;
  dialog: HoldDialogState | null;
} {
  const [pending, setPending] = useState<Pending | null>(null);

  const catchHold = (error: unknown, retry: (reason: string) => void): boolean => {
    if (!(error instanceof AccidentHoldError)) return false;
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

  return { catchHold, dialog };
}
