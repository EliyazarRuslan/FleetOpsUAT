'use client';

import type { DetailingJob } from './types';
import { s } from './constants';
import type { ReorderAvailability } from './slotReorderState';
import { targetHelpId, type ReorderTarget } from './laneReorderCache';
import { useRunOrderSave } from './useReorderMutation';
import { useRunOrder, type RunOrderApi } from './useRunOrder';

export type { ReorderHandleEvents, RowReorder } from './useRunOrder';

/**
 * Where a slot-table panel's order is saved: the timed slots per date
 * (slot_order); the Breakdown jobs panel is cross-day (its open jobs stay on
 * every board from their job_date), so it is a lane_rank section.
 */
export function panelReorderTarget(slotKey: string, date: string): ReorderTarget {
  return slotKey === 'BREAKDOWN' ? { kind: 'section', section: 'BREAKDOWN', date } : { kind: 'slot', date, slot: slotKey };
}

const plateOf = (j: DetailingJob) => s(j.vehicleNumber);

/**
 * Drag-to-reorder for one slot-table panel (see useRunOrder). `jobs` is the
 * panel in its run order; `ordered` adds any just-dropped move — the panel
 * sorts / filters from it.
 */
export function useSlotReorder(input: { slotKey: string; date: string; jobs: DetailingJob[]; availability: ReorderAvailability }) {
  const target = panelReorderTarget(input.slotKey, input.date);
  const save = useRunOrderSave(target);
  return useRunOrder({ helpId: targetHelpId(target), rows: input.jobs, availability: input.availability, plateOf, save });
}

export type SlotReorderApi = RunOrderApi<DetailingJob>;
