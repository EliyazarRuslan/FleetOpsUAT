/** An open workshop job as /api/workshop returns it (fields the modal uses). */
export interface OpenWorkshopJob {
  id: string;
  workshopName: string | null;
  status: string;
  vehicle?: { vehicleNumber: string | null; model: string | null } | null;
  vehicleNumber?: string | null;
}

/** The API caps a page at 200 rows. */
const PAGE_LIMIT = 200;
/** Safety stop: 50 pages = 10,000 open jobs, far beyond any real queue. */
const MAX_PAGES = 50;

interface WorkshopPage {
  success?: boolean;
  error?: string;
  data?: OpenWorkshopJob[];
  meta?: { total?: number };
}

async function fetchPage(fetcher: typeof fetch, page: number): Promise<WorkshopPage> {
  const res = await fetcher(`/api/workshop?page=${page}&limit=${PAGE_LIMIT}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as WorkshopPage;
  if (body.success === false) throw new Error(body.error || 'Failed to load workshop jobs');
  return body;
}

/**
 * Every open workshop job, paging through the API. Without ?page the API
 * silently returns only the newest 200, which hid older open jobs.
 */
export async function fetchAllOpenWorkshopJobs(
  fetcher: typeof fetch = fetch,
): Promise<{ jobs: OpenWorkshopJob[]; total: number }> {
  let jobs: OpenWorkshopJob[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await fetchPage(fetcher, page);
    const rows = body.data ?? [];
    jobs = [...jobs, ...rows];
    if (rows.length < PAGE_LIMIT || jobs.length >= (body.meta?.total ?? 0)) return { jobs, total: jobs.length };
    if (page === MAX_PAGES) return { jobs, total: body.meta?.total ?? jobs.length };
  }
  return { jobs, total: jobs.length };
}
