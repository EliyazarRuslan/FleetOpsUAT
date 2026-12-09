'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RateTabKey } from '@/lib/limousineRates';
import { fetchChauffeurJobs } from '../_lib/chauffeurJobsApi';
import { fetchList } from '../_lib/jobFormRequests';
import type { Booking, LimousineAccount } from '../_lib/limousineBookings';
import { CHAUFFEUR_JOBS_QUERY_KEY, RATE_TABS_QUERY_KEY } from '../_lib/queryKeys';

/** Ticks every `ms` so time-derived statuses flip on screen in real time. */
export function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** The page's lists: Limousine jobs, Chauffeur jobs, accounts and the Rates sub-tab names. */
export function useLimousineData() {
  // Chauffeur jobs for the header search and the Unassigned alert (the Chauffeur list shares this query).
  const chauffeurJobs = useQuery({ queryKey: CHAUFFEUR_JOBS_QUERY_KEY, queryFn: fetchChauffeurJobs, refetchInterval: 60_000 });
  const bookings = useQuery<{ success: boolean; data: Booking[] }>({
    queryKey: ['limousine-jobs'],
    // Picks up the server sweep's stored completions (and other users' edits).
    refetchInterval: 60_000,
    queryFn: () => fetchList('/api/bookings', 'Unable to load jobs'),
  });
  // Rates sub-tab names (renamable; defaults until the names table exists).
  const rateTabs = useQuery<{ data: { key: RateTabKey; label: string }[] }>({
    queryKey: RATE_TABS_QUERY_KEY,
    queryFn: () => fetchList('/api/limousine/rate-tabs', 'Unable to load rate tabs'),
  });
  const accounts = useQuery<{ success: boolean; data: LimousineAccount[] }>({
    queryKey: ['limousine-accounts'],
    queryFn: () => fetchList('/api/limousine/accounts', 'Unable to load existing accounts'),
  });
  const accountList = accounts.data?.data;
  return {
    bookings,
    jobs: bookings.data?.data ?? [],
    chauffeurJobs: chauffeurJobs.data?.data ?? [],
    rateTabNames: rateTabs.data?.data,
    accounts,
    accountList,
    accountById: new Map((accountList ?? []).map((a) => [a.id, a])),
  };
}
