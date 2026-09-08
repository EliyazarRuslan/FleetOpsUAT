import type { useBreakdownCard } from './useBreakdownCard';

type CardResolution = Pick<
  ReturnType<typeof useBreakdownCard>,
  'assignments' | 'dispatchedCard' | 'fallbackFetched' | 'breakdownCard'
>;

/**
 * Once the report is filed the job is done and the form closes to this
 * runner. Two ways we learn that:
 *  - the queue loaded and this job is no longer on it (submitting the report
 *    completes the dispatch, which drops the card) — positive knowledge, so
 *    an offline load with no queue data at all leaves the form open; and
 *  - the server rejected a submit with 409 because a report already exists
 *    (the case an offline replay hits) — `serverLocked`.
 *
 * Locked once we positively know the case is gone: not in the queue AND the
 * pool fallback also came back empty/resolved. A pool case the caller was
 * never dispatched stays open — any SRT may file the report.
 */
export function isFormLocked(serverLocked: boolean, card: CardResolution): boolean {
  return (
    serverLocked ||
    (card.assignments != null && !card.dispatchedCard && card.fallbackFetched && !card.breakdownCard)
  );
}
