/** The Jobs lists (open and Completed together) — one condensed row per job (company · date · time),
 *  filtered by date range, status, company and job ID, and sorted. */

export interface JobRow {
  id: string;
  jobCode?: string | null;
  company: string;
  /** The account's full company name — the Company filter matches it too. */
  companyName?: string | null;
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
  /** Every Job type field filled (the job reads Assigned, or Completed). */
  assigned: boolean;
  /** Assigned to a subcon (Job type Farm-Out). */
  farmOut?: boolean;
  /** The job reads Completed. */
  completed?: boolean;
  /** Its Maximo invoice stage (null / absent = no invoice in Maximo). */
  invoice?: InvoiceStage | null;
}

/** A Completed job's Maximo invoice: Created (invoice number issued) or Billed (Maximo status billed). */
export type InvoiceStage = 'created' | 'billed';

/** nearest = job date/time closest to now first; recent = newest created first; company = A–Z. */
export type JobSort = 'nearest' | 'recent' | 'company';
/** Status filter — Assigned is in-house only; Farm-Out Assigned is subcon jobs. A Completed job moves on to
 *  Invoice Created, then Invoice Billed, as its Maximo invoice does; each filter keeps the jobs whose pill reads it. */
export type JobStatusFilter = 'all' | 'unassigned' | 'farm-out' | 'assigned' | 'completed' | 'invoice-created' | 'invoice-billed';

/** Time range · Status · Company · Job ID · Sort by — the bar over every job list. */
export interface JobListFilters {
  /** YYYY-MM-DD, or '' for no bound. */
  dateFrom: string;
  dateTo: string;
  status: JobStatusFilter;
  company: string;
  jobId: string;
  sort: JobSort;
}
export const DEFAULT_JOB_LIST_FILTERS: JobListFilters = { dateFrom: '', dateTo: '', status: 'all', company: '', jobId: '', sort: 'nearest' };

export function jobRowStatusMatches(row: JobRow, filter: JobStatusFilter): boolean {
  if (filter === 'all') return true;
  if (row.completed) {
    const stage = row.invoice ?? null;
    return filter === 'completed' ? stage === null : filter === `invoice-${stage}`;
  }
  if (filter === 'completed' || filter === 'invoice-created' || filter === 'invoice-billed') return false;
  if (filter === 'unassigned') return !row.assigned;
  return row.assigned && Boolean(row.farmOut) === (filter === 'farm-out');
}

/** Company from a stored customer name — "Jane Tan (Acme Pte Ltd)" → "Acme Pte Ltd". */
export function companyOfCustomerName(customerName: string): string {
  return /\(([^()]+)\)\s*$/.exec(customerName)?.[1].trim() || customerName.trim();
}

/** The job runs on any day in [dateFrom, dateTo] — a multi-day job counts on each of its days. */
export function jobRowInDateRange(row: JobRow, dateFrom: string, dateTo: string): boolean {
  const last = row.dropoffDate && row.dropoffDate > row.date ? row.dropoffDate : row.date;
  return (!dateFrom || last >= dateFrom) && (!dateTo || row.date <= dateTo);
}

export function jobRowMatchesFilters(row: JobRow, f: JobListFilters): boolean {
  const company = f.company.trim().toLowerCase();
  const jobId = normalizeJobId(f.jobId);
  return jobRowInDateRange(row, f.dateFrom, f.dateTo)
    && jobRowStatusMatches(row, f.status)
    && (!company || row.company.toLowerCase().includes(company) || (row.companyName ?? '').toLowerCase().includes(company))
    && (!jobId || (row.jobCode ?? '').toLowerCase().includes(jobId));
}

/** The job's start as epoch ms (local time); a job without a time counts from midnight. */
const startMs = (r: JobRow) => new Date(`${r.date}T${r.time ?? '00:00'}:00`).getTime();

/** nearest = job date/time closest to `now` first (upcoming or past), earlier first on a tie;
 *  recent = newest created first; company = A–Z, then nearest within a company. */
export function sortJobRows(rows: readonly JobRow[], sort: JobSort, now: Date = new Date()): JobRow[] {
  const t = now.getTime();
  const byNearest = (a: JobRow, b: JobRow) => Math.abs(startMs(a) - t) - Math.abs(startMs(b) - t) || startMs(a) - startMs(b);
  const byRecent = (a: JobRow, b: JobRow) => b.createdAt.localeCompare(a.createdAt);
  return [...rows].sort(sort === 'company'
    ? (a, b) => a.company.localeCompare(b.company, 'en', { sensitivity: 'base' }) || byNearest(a, b)
    : sort === 'recent' ? byRecent : byNearest);
}

/** Filter, then sort. */
export function filterJobRows(rows: readonly JobRow[], f: JobListFilters, now: Date = new Date()): JobRow[] {
  return sortJobRows(rows.filter((r) => jobRowMatchesFilters(r, f)), f.sort, now);
}

/** "#7p0uvt " → "7p0uvt" — a typed job ID, compared case-insensitively. */
export function normalizeJobId(text: string): string {
  return text.trim().replace(/^#/, '').toLowerCase();
}
