import { jobMatchesNeedsYou, type NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob } from './types';
import { TASK_ROW, s } from './constants';

/** Dim / highlight a row against the active Needs-you filter. */
export function needsYouClass(job: DetailingJob, slotKey: string, filter: NeedsYouCategory | null): string {
  if (!filter) return '';
  // polish-allow:disabled-fade The row falls outside the active filter.
  return jobMatchesNeedsYou(job, slotKey, filter) ? 'bg-[var(--status-danger-bg)]/40' : 'opacity-30';
}

/** The open row: gold tint with a 3px gold inset on its leading edge (v2). */
export const EXPANDED_ROW = 'bg-[var(--row-selected-bg)] shadow-[inset_3px_0_0_var(--color-primary)]';

/** Expanded highlight, else the task-status rail, else the hover tint. */
export function taskRowClass(job: DetailingJob, expanded: boolean): string {
  if (expanded) return EXPANDED_ROW;
  return TASK_ROW[s(job.taskStatus)] ?? 'hover:bg-neutral-50/50';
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
