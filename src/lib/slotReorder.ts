// Manual run order inside a timed planner slot (09:30 / 11:30 / 13:30).
// Shared by the reorder endpoint and the Command Center panels so the server
// and the optimistic client apply exactly the same rule.
import { SLOT_LIMITS, SLOT_LABELS } from './detailingSlots';

/** Upper bound on ids per reorder — far above any slot capacity, keeps the
 *  single UPDATE's parameter list small. */
export const MAX_REORDER_IDS = 100;

/** Only the timed lanes carry a dispatcher-set run order. */
export function isReorderableSlot(slot: string): boolean {
  return Object.hasOwn(SLOT_LIMITS, slot);
}

/** Display label for a reorderable slot ("09:30"); the key when unknown. */
export function reorderSlotLabel(slot: string): string {
  return SLOT_LABELS[slot] ?? slot;
}

/** New array with the item at `from` moved to `to` (both clamped). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const last = list.length - 1;
  if (last < 0) return [];
  const src = Math.min(Math.max(from, 0), last);
  const dst = Math.min(Math.max(to, 0), last);
  if (src === dst) return [...list];
  const without = [...list.slice(0, src), ...list.slice(src + 1)];
  return [...without.slice(0, dst), list[src], ...without.slice(dst)];
}

/**
 * Lay `ordered` (a subset of `current`) into the positions its members
 * currently hold, leaving every other id where it is. A filtered board (PIC
 * filter, search) reorders only what it shows; a job another CCE added since
 * the board loaded keeps its place instead of failing the write. Ids in
 * `ordered` that `current` lacks are ignored (another cached view may hold a
 * different subset).
 */
export function mergeSubsetOrder(current: readonly string[], ordered: readonly string[]): string[] {
  const present = new Set(current);
  const kept = [...new Set(ordered)].filter((id) => present.has(id));
  const wanted = new Set(kept);
  let next = 0;
  return current.map((id) => (wanted.has(id) ? kept[next++] : id));
}

/** Screen-reader line after a move: "GBA1234X moved to position 3 of 7". */
export function positionAnnouncement(plate: string, position: number, total: number): string {
  return `${plate || 'Job'} moved to position ${position} of ${total}`;
}
