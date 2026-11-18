/** Existing jobs list — one condensed row per job (company · date · time),
 *  searchable across all three and sortable by recency or company. */
import { formatHrs, formatJobDate } from '@/lib/limousineTrip';

export interface JobRow {
  id: string;
  jobCode?: string | null;
  company: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, or null for bookings made without a pickup time */
  time: string | null;
  /** HH:MM — Disposal jobs only */
  dropoffTime?: string | null;
  /** YYYY-MM-DD — Disposal jobs only */
  dropoffDate?: string | null;
  /** ISO timestamp the job was created */
  createdAt: string;
  /** Every Job type field filled (the job reads Assigned). */
  assigned: boolean;
}

export type JobSort = 'recent' | 'company';
/** Status filter — applied independently of the sort. */
export type JobStatusFilter = 'all' | 'unassigned' | 'assigned';

export function jobRowStatusMatches(row: JobRow, filter: JobStatusFilter): boolean {
  return filter === 'all' || (filter === 'assigned') === row.assigned;
}

/** Company from a stored customer name — "Jane Tan (Acme Pte Ltd)" → "Acme Pte Ltd". */
export function companyOfCustomerName(customerName: string): string {
  return /\(([^()]+)\)\s*$/.exec(customerName)?.[1].trim() || customerName.trim();
}

/** Every whitespace-separated term must appear in the job code, company, date
 *  ("30 Sep 2026" or "2026-09-30") or time ("1405hrs" / "1405" / "14:05"). */
export function jobRowMatches(row: JobRow, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    row.jobCode, row.jobCode ? `#${row.jobCode}` : '',
    row.company, formatJobDate(row.date), row.date,
    ...(row.dropoffDate && row.dropoffDate !== row.date ? [formatJobDate(row.dropoffDate), row.dropoffDate] : []),
    ...[row.time, row.dropoffTime].flatMap((t) => (t ? [formatHrs(t), t] : [])),
  ].join(' ').toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

/** recent = newest created first; company = A–Z, then newest first within a company. */
export function sortJobRows(rows: readonly JobRow[], sort: JobSort): JobRow[] {
  const byRecent = (a: JobRow, b: JobRow) => b.createdAt.localeCompare(a.createdAt);
  return [...rows].sort(sort === 'company'
    ? (a, b) => a.company.localeCompare(b.company, 'en', { sensitivity: 'base' }) || byRecent(a, b)
    : byRecent);
}
