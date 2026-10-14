'use client';

import { useState } from 'react';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';

/**
 * Where a queued Depart is in the offline queue:
 * `waiting` (parked / not seen yet), `drained` (replayed — the server has it),
 * `set-aside` (replay refused, e.g. a 409 — shown on /m/sync), `none` (not watching).
 */
export type QueuedDepartState = 'none' | 'waiting' | 'drained' | 'set-aside';

export function useQueuedDepart(queueId: string, watching: boolean): QueuedDepartState {
  const { items } = useOfflineQueue();
  // "Gone" only means drained once the item has been seen in the queue
  // (the shared queue snapshot can lag the enqueue by a poll).
  const [seen, setSeen] = useState(false);
  if (!watching) {
    if (seen) setSeen(false);
    return 'none';
  }
  const item = items.find((i) => i.id === queueId);
  if (item && !seen) setSeen(true);
  if (item) return item.failed ? 'set-aside' : 'waiting';
  return seen ? 'drained' : 'waiting';
}
