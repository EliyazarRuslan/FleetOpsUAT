import type { VehicleTimelineEvent } from './types';

/**
 * Month bucketing for the timeline. Everything is pinned to Singapore time so
 * an event just after midnight SGT lands in the month an operator would expect,
 * regardless of where the browser thinks it is.
 */

const SG_TIME_ZONE = 'Asia/Singapore';

// One formatter, read via parts — the label is assembled from the parts rather
// than a locale's date order, so the heading is always "Month YYYY".
const SG_YEAR_MONTH = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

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

  const parts = SG_YEAR_MONTH.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const name = MONTH_NAMES[Number(month) - 1] ?? month;

  return { key: `${year}-${month}`, label: `${name} ${year}` };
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
