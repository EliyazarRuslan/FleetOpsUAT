import type { WorkshopJob } from './workshopJobs';

/** The API caps a page at 200 rows. */
const PAGE_LIMIT = 200;
/** Safety stop: 25 pages = 5,000 jobs (a very broad search over history). */
const MAX_PAGES = 25;

export interface AllWorkshopJobs {
  jobs: WorkshopJob[];
  /** Jobs the server matched — more than `jobs.length` only when the safety stop hit. */
  total: number;
  truncated: boolean;
}

interface WorkshopPage {
  success?: boolean;
  error?: string;
  data?: WorkshopJob[];
  meta?: { total?: number };
}

/** GET /api/workshop for one page; a search also looks through completed jobs. */
export function workshopListUrl(search: string, page: number): string {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) });
  if (search) {
    params.set('q', search);
    params.set('includeCompleted', '1');
  }
  return `/api/workshop?${params}`;
}

async function fetchPage(fetcher: typeof fetch, url: string, signal?: AbortSignal): Promise<WorkshopPage> {
  const res = await fetcher(url, signal ? { signal } : undefined);
  const body = (await res.json().catch(() => ({}))) as WorkshopPage;
  if (!res.ok || body.success === false) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function appendUnique(acc: readonly WorkshopJob[], rows: readonly WorkshopJob[]): WorkshopJob[] {
  const seen = new Set(acc.map((j) => j.id));
  return [...acc, ...rows.filter((j) => !seen.has(j.id))];
}

/**
 * Every job matching the search (active jobs only without one), paging the
 * API. Sorting, the status filter, grouping and paging all run on this full
 * set so groups and counts cover every result, not just one page. A job that
 * shifts between pages while loading is kept once.
 */
export async function fetchAllWorkshopJobs(search: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<AllWorkshopJobs> {
  let jobs: WorkshopJob[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    // Pages depend on the previous page's size, so they load in order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const body = await fetchPage(fetcher, workshopListUrl(search, page), signal);
    const rows = body.data ?? [];
    total = body.meta?.total ?? rows.length;
    jobs = appendUnique(jobs, rows);
    if (rows.length < PAGE_LIMIT || page * PAGE_LIMIT >= total) return { jobs, total: jobs.length, truncated: false };
  }
  return { jobs, total, truncated: total > jobs.length };
}
