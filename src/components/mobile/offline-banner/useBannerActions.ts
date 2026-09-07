'use client';

import { useState } from 'react';

export interface BannerActions {
  busy: boolean;
  onRetry: () => Promise<void>;
  onClear: () => Promise<void>;
}

/** Retry-now / clear-queue handlers shared by the amber and attention bars. */
export function useBannerActions(
  flush: () => Promise<unknown>,
  clear: () => Promise<void>,
): BannerActions {
  const [busy, setBusy] = useState(false);

  const onRetry = async () => {
    setBusy(true);
    try {
      await flush();
    } catch (err) {
      console.error('[offline banner] retry failed', err);
    } finally {
      setBusy(false);
    }
  };

  const onClear = async () => {
    if (!window.confirm('Discard all queued submissions? This cannot be undone.')) return;
    setBusy(true);
    try {
      await clear();
    } catch (err) {
      console.error('[offline banner] clear failed', err);
    } finally {
      setBusy(false);
    }
  };

  return { busy, onRetry, onClear };
}
