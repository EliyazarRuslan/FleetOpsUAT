'use client';

import { useState } from 'react';

export interface BannerActions {
  busy: boolean;
  onRetry: () => Promise<void>;
}

/** Retry only: reviewing or discarding queued work belongs on the sync screen. */
export function useBannerActions(
  flush: () => Promise<unknown>,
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

  return { busy, onRetry };
}
