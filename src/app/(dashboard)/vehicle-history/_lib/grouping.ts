import { monthSg } from '@/lib/sgTime';
import { fmtMonth } from '@/lib/format/date';
import type { VehicleTimelineEvent } from './types';

/**
 * Month bucketing for the timeline. Everything is pinned to Singapore time so
 * an event just after midnight SGT lands in the month an operator would expect,
 * regardless of where the browser thinks it is.
 */

/** Bucket for events whose timestamp the server couldn't resolve. */
export const UNDATED_KEY = 'undated';

export interface MonthGroup {
  /** Stable React key — `YYYY-MM` in SGT, or `undated`. */
  key: string;
  /** Human heading, e.g. "July 2026". */
  label: string;
  events: VehicleTimelineEvent[];
}

function monthIdentity(at: string): { key: string; label: string } {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) {
    return { key: UNDATED_KEY, label: 'Undated' };
  }

  return { key: monthSg(date), label: fmtMonth(date) };
}

/**
 * Group a newest-first event list into month buckets, preserving both the
 * incoming event order and the order in which months are first seen. Events
 * from the same month arriving in separate pages merge into one bucket.
 */
export function groupEventsByMonth(events: readonly VehicleTimelineEvent[]): MonthGroup[] {
  const buckets = new Map<string, MonthGroup>();

  for (const event of events) {
    const { key, label } = monthIdentity(event.at);
    const existing = buckets.get(key);
    if (existing) {
      existing.events.push(event);
    } else {
      buckets.set(key, { key, label, events: [event] });
    }
  }

  return Array.from(buckets.values());
}
