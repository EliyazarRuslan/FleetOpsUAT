'use client';

import type { LaneSection } from '@/lib/laneOrder';
import type { ReorderAvailability } from './slotReorderState';
import { targetHelpId, type ReorderTarget } from './laneReorderCache';
import { useRunOrderSave } from './useReorderMutation';
import { useRunOrder, type RunOrderApi } from './useRunOrder';

interface LaneRow {
  id: string;
  vehicleNumber?: string | null;
}

const plateOf = (row: LaneRow) => (row.vehicleNumber ?? '').trim();

/**
 * Drag-to-reorder for one cross-day section (Ready to return, Wait list, a
 * rental lane, Test drive). `rows` must already be in the section's run
 * order (sortByLaneRank over its default order).
 */
export function useLaneRunOrder<T extends LaneRow>(input: {
  section: LaneSection;
  date: string;
  rows: readonly T[];
  availability: ReorderAvailability;
}) {
  const target: ReorderTarget = { kind: 'section', section: input.section, date: input.date };
  const save = useRunOrderSave(target);
  return useRunOrder({ helpId: targetHelpId(target), rows: input.rows, availability: input.availability, plateOf, save });
}

export type LaneRunOrderApi<T extends LaneRow = LaneRow> = RunOrderApi<T>;
