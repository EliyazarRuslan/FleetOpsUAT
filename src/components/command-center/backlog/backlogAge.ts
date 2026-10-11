import { sgDateString, todaySg } from '@/lib/sgTime';

export type AgeBucket = 'fresh' | 'aging' | 'stale' | 'critical';

/** Age buckets for the Wait List filter chips. Only `critical` is coloured —
 *  it is the one bucket that means "act now". */
export const AGE_BUCKET_META: Record<AgeBucket, { label: string; min: number; max: number }> = {
  fresh: { label: '0–1d', min: 0, max: 1 },
  aging: { label: '2–3d', min: 2, max: 3 },
  stale: { label: '4–7d', min: 4, max: 7 },
  critical: { label: '7+d', min: 8, max: Infinity },
};

/** Whole days waiting, at SGT day granularity (a job entered yesterday reads 1d). */
export function daysWaiting(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const start = new Date(iso);
  if (isNaN(start.getTime())) return null;
  const startMid = new Date(`${sgDateString(start)}T00:00:00Z`).getTime();
  const todayMid = new Date(`${todaySg()}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((todayMid - startMid) / 86_400_000));
}

export function bucketFor(days: number | null): AgeBucket | null {
  if (days == null) return null;
  const keys = Object.keys(AGE_BUCKET_META) as AgeBucket[];
  return keys.find((key) => days >= AGE_BUCKET_META[key].min && days <= AGE_BUCKET_META[key].max) ?? null;
}

/** Rows per page in every paged lane (Wait List, Test Drive, Cancelled). */
export const PAGE_SIZE = 5;

/**
 * Clamped page window over a lane. The requested page is clamped rather than
 * trusted: a filter change or a background refetch can shrink the list under
 * the current page, and an empty page reads as "the lane is empty".
 */
export function pageWindow<T>(items: readonly T[], page: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(page, 0), pageCount - 1);
  const start = current * PAGE_SIZE;
  const visible = items.slice(start, start + PAGE_SIZE);
  return { pageCount, current, start, visible };
}
