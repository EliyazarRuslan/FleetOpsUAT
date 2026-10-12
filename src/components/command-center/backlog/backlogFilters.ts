import { sgDateString } from '@/lib/sgTime';
import { normalisePlateQuery } from '@/lib/format/plate';

/**
 * Job PIC filter, same rule as the board query (`job_pic LIKE %pic%`):
 * case-insensitive contains; an empty filter passes everything.
 */
export function matchesPic(jobPic: string | null | undefined, filter: string): boolean {
  const f = filter.trim().toLowerCase();
  if (!f) return true;
  return (jobPic ?? '').toLowerCase().includes(f);
}

/** The Cancelled list's searchable fields. */
export interface CancelledFilterable {
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  remarks: string | null;
  cancelledReason?: string | null;
  cancelledBy: string | null;
  cancelledByName?: string | null;
  cancelledAt: string | null;
}

export interface CancelledFilter {
  /** Free text: plate (spaces/case ignored), company, scope, reason, who. */
  query: string;
  /** Inclusive SGT 'yyyy-MM-dd' bounds on the cancelled date; '' = open. */
  from: string;
  to: string;
}

const compact = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, '').toUpperCase();

function matchesQuery(j: CancelledFilterable, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const plateQ = compact(normalisePlateQuery(q));
  if (plateQ && compact(j.vehicleNumber).includes(plateQ)) return true;
  const text = [j.company, j.jobScope, j.remarks, j.cancelledReason, j.cancelledBy, j.cancelledByName]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return text.includes(q.toLowerCase());
}

function cancelledDay(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : sgDateString(d);
}

function matchesRange(j: CancelledFilterable, from: string, to: string): boolean {
  if (!from && !to) return true;
  const day = cancelledDay(j.cancelledAt);
  if (!day) return false;
  return (!from || day >= from) && (!to || day <= to);
}

/** Cancelled rows matching the search box and the date range, order kept. */
export function filterCancelled<T extends CancelledFilterable>(jobs: readonly T[], f: CancelledFilter): T[] {
  return jobs.filter((j) => matchesQuery(j, f.query) && matchesRange(j, f.from, f.to));
}
