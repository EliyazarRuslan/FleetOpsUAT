/* ----------------------------------------------------------------------------
 * Workshop list shaping — sort, status filter options, cross-page grouping.
 * The page loads the full filtered set (see workshopFetch.ts), so every step
 * here works on all results, never on one page. Pure; no React.
 * -------------------------------------------------------------------------- */

import { statusLabel } from '@/lib/status/statusTone';
import { groupJobs, type DisplayGroup, type GroupBy, type WorkshopJob } from './workshopJobs';

/** Workflow order for the status filter; unknown statuses follow, A–Z. */
const STATUS_ORDER = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED', 'CANCELLED'];

function daysAt(job: WorkshopJob, now: number): number {
  const end = job.completedAt ? new Date(job.completedAt).getTime() : now;
  return Math.max(0, (end - new Date(job.checkedInAt).getTime()) / 86_400_000);
}

/** Longest time in the workshop first (check-in → completion, or → now). Returns a new array. */
export function sortByDurationDesc(jobs: readonly WorkshopJob[], now: number = Date.now()): WorkshopJob[] {
  return [...jobs].sort((a, b) => daysAt(b, now) - daysAt(a, now));
}

/** Jobs per status code. */
export function statusCounts(jobs: readonly WorkshopJob[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const j of jobs) counts.set(j.status, (counts.get(j.status) ?? 0) + 1);
  return Object.fromEntries(counts);
}

function statusRank(status: string): number {
  const i = STATUS_ORDER.indexOf(status);
  return i === -1 ? STATUS_ORDER.length : i;
}

export interface StatusOption {
  label: string;
  value: string;
  count: number;
}

/**
 * "All statuses" plus each status that has jobs in the loaded set, with its
 * count. Without a search only active jobs load, so only active statuses show.
 * The current choice stays listed (count 0) so the control never goes blank.
 */
export function statusFilterOptions(counts: Readonly<Record<string, number>>, current: string): StatusOption[] {
  const present = Object.keys(counts).filter((s) => counts[s] > 0);
  const codes = current && !present.includes(current) ? [...present, current] : present;
  const sorted = [...codes].sort((a, b) => statusRank(a) - statusRank(b) || a.localeCompare(b));
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return [
    { label: 'All statuses', value: '', count: total },
    ...sorted.map((s) => ({ label: statusLabel(s), value: s, count: counts[s] ?? 0 })),
  ];
}

/** Jobs with this status; the same array when no status is chosen. */
export function filterByStatus(jobs: readonly WorkshopJob[], status: string): readonly WorkshopJob[] {
  return status ? jobs.filter((j) => j.status === status) : jobs;
}

/** A group's rows on the current page, with the whole group's size for its band. */
export interface PagedGroup extends DisplayGroup {
  total: number;
}

/**
 * One page of the grouped list: the groups are built from every result, then
 * the flattened rows are sliced, so a band's count is the group's full size
 * even when the group spans pages.
 */
export function pageGroups(groups: readonly DisplayGroup[], page: number, pageSize: number): PagedGroup[] {
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  let offset = 0;
  return groups.flatMap((g) => {
    const from = Math.max(start - offset, 0);
    const to = Math.min(end - offset, g.items.length);
    offset += g.items.length;
    return from < to ? [{ ...g, items: g.items.slice(from, to), total: g.items.length }] : [];
  });
}

export interface WorkshopViewOptions {
  status: string;
  groupBy: GroupBy;
  /** Requested 1-based page; clamped to the last page. */
  page: number;
  pageSize: number;
  now?: number;
}

export interface WorkshopView {
  groups: PagedGroup[];
  statusOptions: StatusOption[];
  /** Jobs after the status filter (all pages). */
  filteredCount: number;
  pageCount: number;
  page: number;
}

/** Everything the list renders, from the full result set: sort → status → group → page. */
export function buildWorkshopView(jobs: readonly WorkshopJob[], opts: WorkshopViewOptions): WorkshopView {
  const sorted = sortByDurationDesc(jobs, opts.now);
  const filtered = filterByStatus(sorted, opts.status);
  const pageCount = Math.max(1, Math.ceil(filtered.length / opts.pageSize));
  const page = Math.min(Math.max(1, opts.page), pageCount);
  return {
    groups: pageGroups(groupJobs([...filtered], opts.groupBy), page, opts.pageSize),
    statusOptions: statusFilterOptions(statusCounts(jobs), opts.status),
    filteredCount: filtered.length,
    pageCount,
    page,
  };
}
