import { useMemo, useState } from 'react';
import type { BacklogJob } from '../BacklogRow';
import { bucketFor, daysWaiting, pageWindow, type AgeBucket } from './backlogAge';

export type AgeFilter = 'all' | AgeBucket;
export type SortKey = 'oldest' | 'newest' | 'company';
export type WaitJob = BacklogJob & { days: number | null; bucket: AgeBucket | null };

function matches(j: WaitJob, ageFilter: AgeFilter, q: string): boolean {
  if (ageFilter !== 'all' && j.bucket !== ageFilter) return false;
  if (!q) return true;
  return `${j.vehicleNumber ?? ''} ${j.company ?? ''} ${j.jobScope ?? ''}`.toLowerCase().includes(q);
}

function compare(sort: SortKey) {
  return (a: WaitJob, b: WaitJob) => {
    if (sort === 'company') return (a.company ?? '').localeCompare(b.company ?? '');
    const da = a.days ?? -1;
    const db = b.days ?? -1;
    return sort === 'oldest' ? db - da : da - db;
  };
}

/**
 * Wait List triage: search, age filter, sort and paging. Every control
 * resets the pager — page 3 of the old result set is meaningless.
 */
export function useWaitListTriage(jobs: BacklogJob[]) {
  const [search, setSearchRaw] = useState('');
  const [ageFilter, setAgeFilterRaw] = useState<AgeFilter>('all');
  const [sort, setSortRaw] = useState<SortKey>('oldest');
  const [page, setPage] = useState(0);

  const decorated = useMemo<WaitJob[]>(
    () => jobs.map((j) => { const days = daysWaiting(j.waitingSince); return { ...j, days, bucket: bucketFor(days) }; }),
    [jobs],
  );
  const counts = useMemo(() => {
    const c: Record<AgeFilter, number> = { all: decorated.length, fresh: 0, aging: 0, stale: 0, critical: 0 };
    for (const d of decorated) if (d.bucket) c[d.bucket] += 1;
    return c;
  }, [decorated]);
  const sorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    return decorated.filter((j) => matches(j, ageFilter, q)).sort(compare(sort));
  }, [decorated, ageFilter, search, sort]);

  // Page first, then split the page — the pinned Critical group shows this
  // page's critical jobs, so the counters match the rows on screen.
  const { pageCount, current, start, visible } = pageWindow(sorted, page);
  const pinCritical = ageFilter === 'all';
  const critical = pinCritical ? visible.filter((j) => j.bucket === 'critical') : [];
  const rest = pinCritical ? visible.filter((j) => j.bucket !== 'critical') : visible;

  return {
    search, setSearch: (v: string) => { setSearchRaw(v); setPage(0); },
    ageFilter, setAgeFilter: (v: AgeFilter) => { setAgeFilterRaw(v); setPage(0); },
    sort, setSort: (v: SortKey) => { setSortRaw(v); setPage(0); },
    setPage, counts, sorted, pageCount, current, start, visibleCount: visible.length, critical, rest,
  };
}
