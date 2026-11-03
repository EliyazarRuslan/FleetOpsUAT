/**
 * Timeline range selection.
 *
 * The server takes `since` (inclusive lower bound) and `before` (exclusive
 * newest-first cursor). A custom "to" date therefore seeds the first `before`
 * cursor rather than needing an extra param.
 *
 * Singapore has no DST, so a fixed +08:00 offset converts a calendar date to
 * the right instant without pulling in a date library.
 */

const SG_OFFSET = '+08:00';

export type RangePresetId = '1m' | '3m' | '1y' | 'all';

export interface RangePreset {
  id: RangePresetId;
  label: string;
  /** Whole months back from today; null = the whole history. */
  months: number | null;
}

export const RANGE_PRESETS: readonly RangePreset[] = [
  { id: '1m', label: '1 month', months: 1 },
  { id: '3m', label: '3 months', months: 3 },
  { id: '1y', label: '1 year', months: 12 },
  { id: 'all', label: 'All', months: null },
] as const;

export interface RangeSelection {
  preset: RangePresetId | 'custom';
  /** `YYYY-MM-DD`, only meaningful when preset is `custom`. */
  from: string;
  to: string;
}

export const DEFAULT_RANGE: RangeSelection = { preset: 'all', from: '', to: '' };

/** Midnight SGT on the given calendar date, as an ISO instant. */
export function startOfDaySgt(date: string): string {
  return new Date(`${date}T00:00:00${SG_OFFSET}`).toISOString();
}

/** The last millisecond of the given calendar date in SGT, as an ISO instant. */
export function endOfDaySgt(date: string): string {
  return new Date(`${date}T23:59:59.999${SG_OFFSET}`).toISOString();
}

function monthsBack(from: Date, months: number): string {
  const shifted = new Date(from);
  shifted.setMonth(shifted.getMonth() - months);
  return shifted.toISOString();
}

/**
 * Resolve a selection into the `since` / `before` the events query should send.
 * `firstEventAt` backs the "All" preset so the request still carries an
 * explicit floor the server can plan against.
 */
export function resolveRange(
  selection: RangeSelection,
  firstEventAt: string | null,
  now: Date = new Date(),
): { since: string | null; before: string | null } {
  if (selection.preset === 'custom') {
    return {
      since: selection.from ? startOfDaySgt(selection.from) : null,
      before: selection.to ? new Date(new Date(startOfDaySgt(selection.to)).getTime() + 86_400_000).toISOString() : null,
    };
  }

  const preset = RANGE_PRESETS.find((candidate) => candidate.id === selection.preset);
  if (!preset || preset.months === null) {
    return { since: firstEventAt, before: null };
  }

  return { since: monthsBack(now, preset.months), before: null };
}

/** True when a custom range has both ends and they're the wrong way round. */
export function isCustomRangeInvalid(selection: RangeSelection): boolean {
  return selection.preset === 'custom' && Boolean(selection.from) && Boolean(selection.to) && selection.from > selection.to;
}
