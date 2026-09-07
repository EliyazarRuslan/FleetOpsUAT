'use client';

import { useEffect, useRef, useState } from 'react';

/** How long the green "Synced" flash stays visible (ms). */
const SYNCED_FLASH_MS = 2500;

/**
 * Flashes `true` for {@link SYNCED_FLASH_MS} when the actively-retrying count
 * transitions from non-empty to empty while online. Set-aside items don't
 * block this — they aren't "in progress", they're waiting on a human.
 */
export function useSyncedFlash(activePending: number, online: boolean): boolean {
  const [showSynced, setShowSynced] = useState(false);
  const prevActivePending = useRef(0);

  useEffect(() => {
    if (prevActivePending.current > 0 && activePending === 0 && online) {
      setShowSynced(true);
      const timer = window.setTimeout(() => setShowSynced(false), SYNCED_FLASH_MS);
      prevActivePending.current = activePending;
      return () => window.clearTimeout(timer);
    }
    prevActivePending.current = activePending;
  }, [activePending, online]);

  return showSynced;
}
