'use client';

import { useSyncExternalStore } from 'react';

const TICK_MS = 2000;
let tick = Date.now();

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(() => {
    tick = Date.now();
    onChange();
  }, TICK_MS);
  return () => clearInterval(timer);
}

function getSnapshot(): number {
  return tick;
}

/**
 * A coarse wall clock (refreshes every couple of seconds) readable during
 * render without an impure `Date.now()` call — enough to tell a live queue
 * claim ("Uploading") from an expired one.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
