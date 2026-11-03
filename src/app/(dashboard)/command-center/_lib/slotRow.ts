import { jobMatchesNeedsYou, type NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob } from './types';
import { TASK_ROW, s } from './constants';

/** Dim / highlight a row against the active Needs-you filter. */
export function needsYouClass(job: DetailingJob, slotKey: string, filter: NeedsYouCategory | null): string {
  if (!filter) return '';
  return jobMatchesNeedsYou(job, slotKey, filter) ? 'bg-[var(--status-danger-bg)]/40' : 'opacity-30';
}

/** Task-status rail, else the expanded/hover tint. */
export function taskRowClass(job: DetailingJob, expanded: boolean): string {
  return TASK_ROW[s(job.taskStatus)] ?? (expanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-neutral-50/50');
}

/** "Carried · day 2" badge copy and tone, or null when never carried. */
export function carriedBadge(job: DetailingJob): { label: string; tone: 'warning' | 'danger'; title: string } | null {
  const count = job.carriedCount ?? 0;
  if (count <= 0) return null;
  return {
    label: `Carried · day ${count + 1}`,
    tone: count >= 2 ? 'danger' : 'warning',
    title: `Not taken since ${job.carriedFromDate ?? 'its original day'} — carried forward ${count} time${count > 1 ? 's' : ''}`,
  };
}

/** Columns on the desktop slot table (incl. the actions column), excluding
 *  the leading run-order column the timed slots add. */
export const SLOT_TABLE_COLS = 13;

/** Column count with or without the run-order column. */
export function slotTableCols(withRunOrder: boolean): number {
  return SLOT_TABLE_COLS + (withRunOrder ? 1 : 0);
}
