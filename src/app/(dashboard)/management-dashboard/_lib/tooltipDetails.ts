/**
 * Extra tooltip lines for the Management Dashboard charts, so a hover tells
 * the whole story — a rate with the counts behind it, a headcount with the
 * work it raised.
 */

import { fmtInt } from '@/lib/format/number';

export interface DetailLine {
  label: string;
  value: string;
}

/** Any chart row — a bucket, a trend point or the raw tooltip payload. */
type Row = object;

const count = (row: Row, key: string): string => fmtInt(Number((row as Record<string, unknown>)[key] ?? 0) || 0);
const lines = (row: Row, pairs: ReadonlyArray<readonly [string, string]>): DetailLine[] =>
  pairs.map(([label, key]) => ({ label, value: count(row, key) }));

/** Outcome rates: created and every outcome as a count. */
export function outcomeDetails(row: Row): DetailLine[] {
  return lines(row, [['Created', 'created'], ['Completed', 'completed'], ['Cancelled', 'cancelled'], ['Failed', 'failed'], ['Still open', 'open']]);
}

/** Jobs created: what has happened to them since. */
export function createdDetails(row: Row): DetailLine[] {
  return lines(row, [['Completed', 'completed'], ['Cancelled', 'cancelled'], ['Still open', 'open']]);
}

/** Manpower: the jobs the active CCEs raised. */
export function manpowerDetails(row: Row): DetailLine[] {
  return lines(row, [['Jobs raised', 'jobs']]);
}

/** Crew completion: the two counts the rate divides. */
export function completionDetails(row: Row): DetailLine[] {
  return lines(row, [['Completed', 'completed'], ['Handled', 'assigned']]);
}
