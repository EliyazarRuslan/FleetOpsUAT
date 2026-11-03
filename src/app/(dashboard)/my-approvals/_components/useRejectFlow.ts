'use client';

import { useState } from 'react';

/**
 * Reject dialog state: the reason (pre-filled from the card's note), its
 * validation error, and open / close guarded by the pending mutation.
 */
export function useRejectFlow(reasonFieldId: string) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setOpen(false);
    setReason('');
    setError(null);
  };

  const start = (note: string) => {
    setReason(note);
    setError(null);
    setOpen(true);
  };

  /** Trimmed reason, or null after flagging the empty field and focusing it. */
  const validReason = (): string | null => {
    const trimmed = reason.trim();
    if (trimmed) {
      setError(null);
      return trimmed;
    }
    setError('A reason is required to reject.');
    // Looked up by id: the Textarea primitive doesn't forward a ref.
    document.getElementById(reasonFieldId)?.focus();
    return null;
  };

  const changeReason = (value: string) => {
    setReason(value);
    if (error) setError(null);
  };

  const close = (pending: boolean) => {
    if (pending) return;
    setOpen(false);
    setError(null);
  };

  return { open, reason, error, reset, start, validReason, changeReason, close };
}
