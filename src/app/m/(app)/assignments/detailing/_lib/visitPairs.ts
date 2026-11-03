import type { MobileWorkshopPair } from '@/lib/mobile/types';

/** The caller's current visit: first pair that is theirs and still open (-1 = none). */
export function currentPairIndex(pairs: readonly MobileWorkshopPair[]): number {
  return pairs.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
}

/** Per-visit milestone mirror for the page's local state. */
export interface NextVisitState {
  visitStarted: boolean | null;
  visitCollected: boolean | null;
  visitReturned: boolean | null;
  visitDelivered: boolean | null;
  /** No open visit of the caller's is left — their scope is complete. */
  scopeCompleted: boolean;
}

/**
 * After the current visit closes: the next outstanding visit (if any) resets
 * the Start gate and milestones; none left means the caller's scope is done.
 * Same rule the page applied inline after Delivered / Collected / Completed Job.
 */
export function nextVisitState(updated: readonly MobileWorkshopPair[]): NextVisitState {
  const nextOut = updated.find((p) => p.mine && !p.completed && !p.unsuccessful);
  return {
    visitStarted: nextOut ? nextOut.started : null,
    visitCollected: nextOut ? nextOut.collected : null,
    visitReturned: nextOut ? nextOut.returned : null,
    visitDelivered: nextOut ? nextOut.delivered : null,
    scopeCompleted: !nextOut,
  };
}

/** Apply a patch to the current visit's pair (no-op copy when there is none). */
export function patchCurrentPair(
  pairs: readonly MobileWorkshopPair[],
  patch: (p: MobileWorkshopPair) => Partial<MobileWorkshopPair>,
): { idx: number; pairs: MobileWorkshopPair[] } {
  const idx = currentPairIndex(pairs);
  if (idx < 0) return { idx, pairs: [...pairs] };
  return { idx, pairs: pairs.map((p, i) => (i === idx ? { ...p, ...patch(p) } : p)) };
}
