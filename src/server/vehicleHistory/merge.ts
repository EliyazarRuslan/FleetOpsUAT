// Vehicle History — windowing, merging and cursor maths.
//
// Pure functions only: no database, no clock of their own. The orchestrator
// (./index) supplies `now`, walks the slice schedule and calls the sources;
// everything about *which* window to read and *how* the merged page is shaped
// lives here so it can be unit-tested without a DB.
import type { TimeRange, VehicleEventType, VehicleTimelineEvent } from './types';
import { VEHICLE_EVENT_TYPES } from './types';

const DAY_MS = 86_400_000;

/** First slice is a quarter back from the cursor — the common case (an active
 *  vehicle) is answered by exactly one round of source queries. */
export const CHUNK_DAYS = 90;

/** A page keeps widening its window until it holds at least this many events
 *  or it runs out of history. Prevents a quiet vehicle from paginating one
 *  empty 90-day chunk at a time. */
export const MIN_PAGE_EVENTS = 50;

/** Successive look-back spans, doubling after the first chunk. A final slice
 *  down to the floor is appended so the schedule always covers the full
 *  range — the contract promises 50 events "if older ones exist within
 *  `since`", which means never giving up before the floor. */
const WIDENING_DAYS = [CHUNK_DAYS, 180, 360, 720, 1440, 2880];

/**
 * Disjoint half-open windows from `windowEnd` back to `floor`, newest first.
 *
 * Consecutive slices share a boundary exactly (`slice[n].from === slice[n+1].to`)
 * so walking them can neither skip nor double-count an event.
 */
export function sliceSchedule(windowEnd: Date, floor: Date): TimeRange[] {
  const slices: TimeRange[] = [];
  let end = windowEnd;

  for (const days of WIDENING_DAYS) {
    if (end.getTime() <= floor.getTime()) return slices;
    const from = new Date(Math.max(floor.getTime(), end.getTime() - days * DAY_MS));
    slices.push({ from, to: end });
    end = from;
  }

  if (end.getTime() > floor.getTime()) slices.push({ from: floor, to: end });
  return slices;
}

/** Half-open membership: `from <= at < to`. */
export function withinRange(event: VehicleTimelineEvent, range: TimeRange): boolean {
  const at = Date.parse(event.at);
  if (Number.isNaN(at)) return false;
  return at >= range.from.getTime() && at < range.to.getTime();
}

/** Newest first, ties broken by id so repeated calls return identical order —
 *  the client keys rows by id and would otherwise see them shuffle. */
export function sortEvents(events: readonly VehicleTimelineEvent[]): VehicleTimelineEvent[] {
  return [...events].sort((a, b) => {
    const delta = Date.parse(b.at) - Date.parse(a.at);
    return delta !== 0 ? delta : a.id.localeCompare(b.id);
  });
}

/** First occurrence of each id wins. Defensive: two sources must never mint
 *  the same id, but a duplicate React key is a worse failure than a lost row. */
export function dedupeById(events: readonly VehicleTimelineEvent[]): VehicleTimelineEvent[] {
  const seen = new Set<string>();
  return events.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
}

export function sortAndDedupe(events: readonly VehicleTimelineEvent[]): VehicleTimelineEvent[] {
  return dedupeById(sortEvents(events));
}

/** Parse the `types` CSV filter. Unknown names are dropped; an empty or absent
 *  filter means "every type". */
export function parseTypes(csv: string | null | undefined): VehicleEventType[] {
  if (!csv || csv.trim() === '') return [...VEHICLE_EVENT_TYPES];
  const known = new Set<string>(VEHICLE_EVENT_TYPES);
  const picked = csv.split(',')
    .map((t) => t.trim().toLowerCase())
    .filter((t) => known.has(t)) as VehicleEventType[];
  return picked.length > 0 ? [...new Set(picked)] : [...VEHICLE_EVENT_TYPES];
}

export function emptyCounts(): Record<VehicleEventType, number> {
  return Object.fromEntries(VEHICLE_EVENT_TYPES.map((t) => [t, 0])) as Record<VehicleEventType, number>;
}
