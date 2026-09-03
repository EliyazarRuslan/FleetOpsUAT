'use client';

import { useQuery } from '@tanstack/react-query';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import type { DetailingResponse, WaitlistJob } from './types';

/**
 * Date-independent companions of the board: the Wait List, the open breakdown
 * count, and tomorrow's occupancy (for the promote modal's capacity display).
 */
export function useBoardSideData() {
  // Wait List — date-less; holds rows across days until promoted.
  const { data: waitlistData } = useQuery<{ success: boolean; data: WaitlistJob[] }>({
    queryKey: ['detailing-waitlist'],
    queryFn: async () => {
      const res = await fetch('/api/detailing/waitlist');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 10_000,
  });

  // Open breakdown count — surfaced in KPI strip.
  const { data: breakdownsData } = useQuery<{ success: boolean; data: unknown[] }>({
    queryKey: ['breakdowns-open'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?status=OPEN');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 30_000,
    staleTime: 10_000,
  });

  // Tomorrow's slot occupancy — used by PromoteModal for capacity display.
  const tomorrowIso = addDaysIso(todaySg(), 1);
  const { data: tomorrowDetail } = useQuery<DetailingResponse>({
    queryKey: ['detailing', tomorrowIso, '', ''],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?date=${tomorrowIso}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 30_000,
  });

  return {
    waitlist: waitlistData?.data ?? [],
    breakdowns: breakdownsData?.data ?? [],
    tomorrowIso,
    tomorrowBoard: tomorrowDetail?.data,
  };
}
