import type { RosterDay, RosterDayInput } from '@/lib/breakdownRoster/types';
import { blankDay, nullable, toDayInput } from './rosterGrid.helpers';
import type { RosterField } from './rosterTypes';

/**
 * Unsaved roster edits while the grid is in edit mode: date → changed fields.
 * Values are raw form strings ('' = no one / no remark). Always replaced, never mutated.
 */
export type RosterDraft = Readonly<Record<string, Readonly<Partial<Record<RosterField, string>>>>>;

export const EMPTY_DRAFT: RosterDraft = Object.freeze({});

/** Stage one cell. A value equal to the saved one removes the cell (and the date once it has no cells). */
export function setDraftCell(
  draft: RosterDraft,
  date: string,
  field: RosterField,
  value: string,
  original: RosterDay | null | undefined,
): RosterDraft {
  const otherFields = Object.fromEntries(Object.entries(draft[date] ?? {}).filter(([f]) => f !== field));
  const unchanged = nullable(value) === nullable(original?.[field]);
  const fields = unchanged ? otherFields : { ...otherFields, [field]: value };
  const otherDates = Object.fromEntries(Object.entries(draft).filter(([d]) => d !== date));
  return Object.keys(fields).length === 0 ? otherDates : { ...otherDates, [date]: fields };
}

/** Number of changed cells. */
export function draftCount(draft: RosterDraft): number {
  return Object.values(draft).reduce((acc, fields) => acc + Object.keys(fields).length, 0);
}

function overlayDay(day: RosterDay, fields: Partial<Record<RosterField, string>>): RosterDay {
  const next = { ...day };
  for (const [field, value] of Object.entries(fields) as [RosterField, string][]) {
    // Remarks keep the raw text so typing spaces works; slots store '' as null.
    next[field] = field === 'remarks' ? value : nullable(value);
  }
  return next;
}

/** Saved days with the draft laid over them (new rows for dates the DB lacks). Same array when the draft is empty. */
export function overlayDraft(days: readonly RosterDay[], draft: RosterDraft): readonly RosterDay[] {
  const dates = Object.keys(draft);
  if (dates.length === 0) return days;
  const known = new Set(days.map((d) => d.date));
  const edited = days.map((d) => (draft[d.date] ? overlayDay(d, draft[d.date]) : d));
  const added = dates.filter((date) => !known.has(date)).sort().map((date) => overlayDay(blankDay(date), draft[date]));
  return [...edited, ...added];
}

/** One full PUT /api/breakdown-roster/days row per changed date (saved row + draft fields), sorted by date. */
export function draftToDayInputs(draft: RosterDraft, days: readonly RosterDay[]): RosterDayInput[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return Object.keys(draft)
    .sort()
    .map((date) => toDayInput(date, byDate.get(date), draft[date] as Record<string, string>));
}
