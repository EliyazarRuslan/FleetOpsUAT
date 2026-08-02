// Replacement-chain durations.
//
// A hop's size is measured in days on cover, never in money: fc_replacement_events
// carries no amount, and nothing downstream may invent one.
//
// The count is a Singapore calendar measurement. assigned_at and released_at are
// UTC instants, so a hop running 09:00 SGT on the 5th to 08:00 SGT on the 10th is
// five days of cover — reading those instants in UTC would put the second
// boundary on the 9th for anything after 16:00 UTC and quietly lose a day.
import { sgDateString } from '@/lib/sgTime';

const DAY_MS = 86_400_000;

function toDate(value: Date | string | null | undefined): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/**
 * Whole days a hop has covered its root: assigned_at → released_at, or → `now`
 * while the hop is still open. Null when the row has no usable assigned_at —
 * old backfilled rows can be sparse, and a missing figure must read as unknown
 * rather than as zero.
 */
export function coverDays(
  assignedAt: Date | string | null | undefined,
  releasedAt: Date | string | null | undefined,
  now: Date = new Date(),
): number | null {
  const start = toDate(assignedAt);
  if (!start) return null;
  const end = toDate(releasedAt) ?? now;
  const days = Math.round(
    (Date.parse(`${sgDateString(end)}T00:00:00Z`) - Date.parse(`${sgDateString(start)}T00:00:00Z`)) / DAY_MS,
  );
  // A release stamped before its assignment is a clock artefact, not negative
  // time on cover.
  return days < 0 ? 0 : days;
}
