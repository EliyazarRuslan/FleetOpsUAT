'use client';

import { useEditableFields } from '@/hooks/useEditableFields';
import { sortByLaneRank, type LaneRanked, type LaneSection } from '@/lib/laneOrder';
import { runOrderAvailability, type ReorderAvailability } from './slotReorderState';
import { useLaneRunOrder } from './useLaneRunOrder';

/** Who may set a run order: the `slotOrder` grant or the Time Slot grant
 *  (null grants = still loading → don't grey; the server enforces). */
export function useCanReorderRunOrder(): boolean {
  const fields = useEditableFields('detailing');
  return fields === null || fields.has('slotOrder') || fields.has('timeSlot');
}

type SectionRow = LaneRanked & { vehicleNumber?: string | null };

/** What the backlog rail's sections need to offer a run order. */
export interface RailRunOrder {
  /** Board date — decides which cross-day jobs the CCE sees. */
  date: string;
  /** The board's Job PIC filter or search is on (rental lanes, Test drive). */
  boardFiltered: boolean;
  /** The Job PIC filter is on (the Wait List ignores the board search). */
  picFiltered: boolean;
}

/**
 * Run order for one cross-day section: `rows` in the section's default order
 * become ranked-first (sortByLaneRank) → `ordered`; `blockers` are the reasons
 * the list is partial / re-sorted right now (first one wins the tooltip).
 */
export function useSectionRunOrder<T extends SectionRow>(input: {
  section: LaneSection;
  date: string;
  rows: readonly T[];
  blockers?: readonly (string | null | false | undefined)[];
  /** No run order on this surface (rendered outside the planner). */
  off?: boolean;
}) {
  const canReorder = useCanReorderRunOrder();
  const availability: ReorderAvailability = input.off ? { kind: 'off' } : runOrderAvailability({ canReorder, blockers: input.blockers });
  const runOrder = useLaneRunOrder({ section: input.section, date: input.date, rows: sortByLaneRank(input.rows), availability });
  return { ...runOrder, api: availability.kind === 'off' ? null : runOrder };
}

export type SectionRunOrder<T extends SectionRow> = ReturnType<typeof useSectionRunOrder<T>>;
