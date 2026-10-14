import { jobQueueState, type QueueByJob } from '@/lib/mobile/jobQueueState';
import type { WorkState } from '@/lib/mobile/statusLanguage';
import type { AssignmentCard } from '@/lib/mobile/types';

/**
 * Local queue state for one job card. A queued write may reference the job
 * by its `id` or, for detailing cards, its `dispatchId`.
 */
export function cardQueueState(card: AssignmentCard, byJob: QueueByJob, now?: number): WorkState | null {
  const ids = card.type === 'DETAILING' ? [card.id, card.dispatchId] : [card.id];
  return jobQueueState(ids, byJob, now);
}
