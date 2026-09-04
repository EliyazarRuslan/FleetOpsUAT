'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { monthRange } from '@/lib/breakdownRoster/rotation';
import type { RosterCrewMember } from '@/lib/breakdownRoster/types';
import { monthSg } from '@/lib/sgTime';
import { apiFetch } from './api';
import { QK_ROSTER, type RosterMonthData } from './rosterTypes';

export function rosterMonthKey(month: string) {
  return [QK_ROSTER, month] as const;
}

export function fetchRosterMonth(month: string): Promise<RosterMonthData> {
  const { from, to } = monthRange(month);
  return apiFetch<RosterMonthData>(`/api/breakdown-roster?from=${from}&to=${to}`);
}

/** Days + crew + holidays for one yyyy-mm month. */
export function useRosterMonth(month: string) {
  return useQuery<RosterMonthData>({
    queryKey: rosterMonthKey(month),
    queryFn: () => fetchRosterMonth(month),
    staleTime: 30_000,
  });
}

/** The SRT crew list, piggy-backing on the current month's roster query (same cache entry as the Roster tab). */
export function useCrew(): RosterCrewMember[] {
  const [month] = useState(() => monthSg());
  const { data } = useRosterMonth(month);
  return data?.crew ?? [];
}
