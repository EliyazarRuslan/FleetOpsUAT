/**
 * Due-date wording for mobile lists (LTA inspections): a readable date plus
 * relative urgency — "Overdue 2 days", "Due today", "Due in 3 days". Pure.
 */
import type { StatusWord } from './statusLanguage';

/** Within this many days a due item reads as "due soon". */
export const DUE_SOON_DAYS = 14;

export type DueBucket = 'overdue' | 'soon' | 'later' | 'unknown';

export function dueBucket(daysLeft: number | null | undefined): DueBucket {
  if (daysLeft == null || !Number.isFinite(daysLeft)) return 'unknown';
  if (daysLeft < 0) return 'overdue';
  if (daysLeft < DUE_SOON_DAYS) return 'soon';
  return 'later';
}

function days(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}

/** Relative urgency; red only when actually overdue. */
export function relativeDue(daysLeft: number | null | undefined): StatusWord {
  const bucket = dueBucket(daysLeft);
  if (bucket === 'unknown' || daysLeft == null) {
    return { label: 'No due date', tone: 'neutral', detail: 'The office has not recorded a due date.' };
  }
  if (bucket === 'overdue') {
    const n = Math.abs(daysLeft);
    return { label: `Overdue ${days(n)}`, tone: 'danger', detail: `The due date passed ${days(n)} ago.` };
  }
  const tone = bucket === 'soon' ? 'warning' : 'neutral';
  if (daysLeft === 0) return { label: 'Due today', tone, detail: 'Due today.' };
  if (daysLeft === 1) return { label: 'Due tomorrow', tone, detail: 'Due tomorrow.' };
  return { label: `Due in ${days(daysLeft)}`, tone, detail: `Due in ${days(daysLeft)}.` };
}

/** "Tue, 14 Oct 2026" in Singapore time; "No date" when missing/invalid. */
export function formatDueDate(value: string | null | undefined): string {
  if (!value) return 'No date';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'No date';
  return d.toLocaleDateString('en-SG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Singapore',
  });
}
