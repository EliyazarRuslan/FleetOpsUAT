'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePageParam, useUrlState } from '@/hooks/useUrlState';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import type { CompletedJob } from './completedJobList.types';
import type { JobDateRange } from './JobCompletedFilters';

/** Must match the page size in /api/detailing/completed. */
export const COMPLETED_PAGE_SIZE = 30;

interface CompletedJobsPage {
  rows: CompletedJob[];
  total: number;
}

interface Filters {
  q: string;
  from: string;
  to: string;
  page: number;
}

async function fetchCompletedJobs({ q, from, to, page }: Filters, signal: AbortSignal): Promise<CompletedJobsPage> {
  const params = new URLSearchParams({ page: String(page) });
  if (q) params.set('q', q);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const res = await fetch(`/api/detailing/completed?${params}`, { signal });
  if (!res.ok) throw new Error(`Failed to load completed jobs (HTTP ${res.status})`);
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Failed to load completed jobs');
  return { rows: json.data, total: json.pagination?.total ?? json.data.length };
}

/** Search, job-date range and page from the query string (?q=&from=&to=&page=). */
export function useCompletedJobs() {
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const search = useSearchQuery({
    initial: params.get('q') ?? '',
    onCommit: (q) => setParams({ q, page: null }),
  });
  const range: JobDateRange = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const setRange = (next: JobDateRange) => setParams({ from: next.from, to: next.to, page: null });
  const filters: Filters = { q: search.query, ...range, page };
  const query = useQuery({
    queryKey: ['job-completed', filters],
    queryFn: ({ signal }) => fetchCompletedJobs(filters, signal),
    placeholderData: keepPreviousData,
  });
  return { search, range, setRange, page, setPage, query, filtered: Boolean(search.query || range.from || range.to) };
}
