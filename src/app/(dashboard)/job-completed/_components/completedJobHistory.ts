import { fromRunnerEvents, mergeHistory, type CaseHistoryEvent } from '@/components/ui/case/historyEvents';
import { eventLabel } from './completedJobDetail.format';
import type { DetailData, TimelineEvent } from './completedJobDetail.types';

const isCompletion = (e: TimelineEvent) =>
  e.type === 'MOBILE_COMPLETED' || (e.type === 'STATUS_CHANGE' && e.status === 'COMPLETED');

/**
 * The completion itself (completed_at / completed_by), unless a runner event
 * already records it — web-completed and recovery jobs have no such event.
 */
function completionEvent(data: DetailData): CaseHistoryEvent[] {
  if (!data.completedAt || data.events.some(isCompletion)) return [];
  return [
    {
      id: `completion:${data.completedAt}`,
      at: data.completedAt,
      title: 'Job completed',
      actor: data.completedBy ?? data.runnerName ?? data.job?.pickUpBy ?? null,
      tone: 'success',
    },
  ];
}

/** Drawer History: runner check-ins plus the completion, newest first. */
export function completedJobHistory(data: DetailData): CaseHistoryEvent[] {
  return mergeHistory(completionEvent(data), fromRunnerEvents(data.events, eventLabel));
}
