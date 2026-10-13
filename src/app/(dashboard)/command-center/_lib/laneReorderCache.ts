// Optimistic cache transforms for a section run-order save: every cached
// copy of the section's rows takes its new lane_rank, so each list (sorted by
// sortByLaneRank) shows the new order before the server confirms it.
import { laneRanksOf, LANE_SECTION_LABELS, withLaneRank, type LaneSection } from '@/lib/laneOrder';
import { reorderSlotLabel } from '@/lib/slotReorder';
import type { DetailingResponse, WaitlistJob } from './types';

/** Where a run order is saved: a timed slot of one date, or a cross-day section. */
export type ReorderTarget =
  | { kind: 'slot'; date: string; slot: string }
  | { kind: 'section'; date: string; section: LaneSection };

export interface WaitlistResponse {
  success: boolean;
  data: WaitlistJob[];
}

/**
 * True only for a real board payload. Other queries share the ['detailing']
 * key prefix (the Early-starts list, failed responses), and
 * setQueriesData({ queryKey: ['detailing'] }) hands every one of them to the
 * updater — anything else must pass through untouched.
 */
export function isBoardResponse(data: unknown): data is DetailingResponse {
  const slots = (data as { data?: { slots?: unknown } } | null | undefined)?.data?.slots;
  return typeof slots === 'object' && slots !== null;
}

/** Board payload with the listed jobs re-ranked (slot lists and Ready to return). */
export function applyLaneRanksToBoard(data: DetailingResponse | undefined, fullOrder: readonly string[]): DetailingResponse | undefined {
  if (!isBoardResponse(data)) return data;
  const ranks = laneRanksOf(fullOrder);
  const slots = Object.fromEntries(Object.entries(data.data.slots).map(([key, jobs]) => [key, jobs.map((j) => withLaneRank(j, ranks))]));
  const returned = data.data.returned?.map((j) => withLaneRank(j, ranks));
  return { ...data, data: { ...data.data, slots, ...(returned ? { returned } : {}) } };
}

/** Wait List payload with the listed jobs re-ranked. */
export function applyLaneRanksToWaitlist(data: WaitlistResponse | undefined, fullOrder: readonly string[]): WaitlistResponse | undefined {
  if (!Array.isArray(data?.data)) return data;
  const ranks = laneRanksOf(fullOrder);
  return { ...data, data: data.data.map((j) => withLaneRank(j, ranks)) };
}

/** The request body for a save of `target`. */
export function reorderBody(target: ReorderTarget, orderedIds: string[], movedId: string): Record<string, unknown> {
  return target.kind === 'slot'
    ? { date: target.date, slot: target.slot, orderedIds, movedId }
    : { section: target.section, date: target.date, orderedIds, movedId };
}

/** "09:30" / "Wait list" — the toast's subject. */
export function targetLabel(target: ReorderTarget): string {
  return target.kind === 'slot' ? reorderSlotLabel(target.slot) : LANE_SECTION_LABELS[target.section];
}

/** id of the list's screen-reader instructions. */
export function targetHelpId(target: ReorderTarget): string {
  return target.kind === 'slot' ? `slot-reorder-help-${target.slot}` : `section-reorder-help-${target.section}`;
}
