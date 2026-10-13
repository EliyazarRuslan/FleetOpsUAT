// Run-order rules for a slot-table panel: the timed slots keep their per-date
// slot_order; the Breakdown jobs panel is a cross-day lane_rank section.
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import { sortByLaneRank } from '@/lib/laneOrder';
import type { DetailingJob } from './types';
import { reorderAvailability, runOrderAvailability, RUN_ORDER_BLOCKED, type ReorderAvailability } from './slotReorderState';

const isLanePanel = (slotKey: string) => slotKey === 'BREAKDOWN';

/** The panel's jobs in run order (the board already sorts the timed slots). */
export function panelRunOrderRows(slotKey: string, jobs: DetailingJob[]): DetailingJob[] {
  return isLanePanel(slotKey) ? sortByLaneRank(jobs) : jobs;
}

/** Whether this panel offers drag-to-reorder, and why not when it can't. */
export function panelReorderAvailability(input: {
  slotKey: string;
  canReorder: boolean;
  sortActive: boolean;
  needsYouFilter: NeedsYouCategory | null;
  listFiltered: boolean;
}): ReorderAvailability {
  if (!isLanePanel(input.slotKey)) return reorderAvailability(input);
  return runOrderAvailability({
    canReorder: input.canReorder,
    blockers: [
      input.sortActive && RUN_ORDER_BLOCKED.sort,
      input.needsYouFilter && RUN_ORDER_BLOCKED.needsYou,
      input.listFiltered && RUN_ORDER_BLOCKED.filter,
    ],
  });
}
