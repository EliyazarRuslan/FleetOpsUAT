import { useState } from 'react';

/**
 * Confirm-then-remove flow for saved photo thumbnails: `ask(url)` opens the
 * confirm sheet, `confirm()` runs the caller's remover and surfaces its error.
 */
export function useRemoveConfirm(remover: ((url: string) => Promise<void>) | undefined, enabled: boolean) {
  const [pending, setPending] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  const ask = enabled && remover ? (url: string) => { setError(''); setPending(url); } : undefined;

  async function confirm() {
    if (!pending || !remover) return;
    setRemoving(true);
    try {
      await remover(pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      setPending(null);
      setRemoving(false);
    }
  }

  return { pending, removing, error, ask, confirm, cancel: () => setPending(null) };
}
