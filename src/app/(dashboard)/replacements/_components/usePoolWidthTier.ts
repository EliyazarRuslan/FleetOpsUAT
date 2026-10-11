'use client';

import { useSyncExternalStore } from 'react';
import { POOL_TIER_QUERIES, type PoolWidthTier } from './poolColumns';

const TIERS = Object.keys(POOL_TIER_QUERIES) as (keyof PoolWidthTier)[];
const NARROW = '0'.repeat(TIERS.length);

function subscribe(onChange: () => void): () => void {
  const lists = Object.values(POOL_TIER_QUERIES).map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener('change', onChange));
  return () => lists.forEach((l) => l.removeEventListener('change', onChange));
}

/** Stable string snapshot ("1101" = xl on, remarks on, ord off, wide on) so React can compare by value. */
function snapshot(): string {
  return TIERS.map((t) => (window.matchMedia(POOL_TIER_QUERIES[t]).matches ? '1' : '0')).join('');
}

/** Which lg-table width tiers the viewport has reached; narrowest on the server. */
export function usePoolWidthTier(): PoolWidthTier {
  const key = useSyncExternalStore(subscribe, snapshot, () => NARROW);
  const on = (t: keyof PoolWidthTier) => key[TIERS.indexOf(t)] === '1';
  return { xl: on('xl'), remarks: on('remarks'), ord: on('ord'), wide: on('wide') };
}
