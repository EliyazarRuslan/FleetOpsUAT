/**
 * Per-job view of the offline queue — which queued writes belong to which
 * job card, and the one work state that card should show. Pure: callers pass
 * the snapshot from `useOfflineQueue().items`.
 */
import type { QueuedItem } from '@/lib/offline/queue';
import { queuedItemJobKeys } from '@/lib/offline/queueDescribe';
import { workStateFromQueue, type WorkState } from './statusLanguage';

export type QueueByJob = ReadonlyMap<string, readonly QueuedItem[]>;

/** Buckets queued writes by every job id they reference. */
export function groupQueueByJob(items: readonly QueuedItem[]): QueueByJob {
  const out = new Map<string, QueuedItem[]>();
  for (const item of items) {
    for (const key of new Set(queuedItemJobKeys(item))) {
      out.set(key, [...(out.get(key) ?? []), item]);
    }
  }
  return out;
}

/**
 * Local work state for a card known by several ids (detailing cards carry
 * both the job `id` and the `dispatchId`). Null when nothing is queued.
 */
export function jobQueueState(
  ids: ReadonlyArray<string | null | undefined>,
  byJob: QueueByJob,
  now: number = Date.now(),
): WorkState | null {
  const seen = new Map<string, QueuedItem>();
  for (const id of ids) {
    if (!id) continue;
    for (const item of byJob.get(id) ?? []) seen.set(item.id, item);
  }
  return workStateFromQueue([...seen.values()], now);
}
