'use client';

import { useQuery } from '@tanstack/react-query';

export interface CcrRosterEntry {
  id: number;
  name: string;
}

/**
 * CCR/SRT field crew for the Recovery/Breakdown Job PIC select — active web
 * users holding BOTH the ccr and srt roles (crew=1), not every CCR. Only
 * fetched when `enabled`; empty until the list lands.
 */
export function useCcrRoster(enabled: boolean): CcrRosterEntry[] {
  const { data } = useQuery<{ success: boolean; data: CcrRosterEntry[] }>({
    queryKey: ['pickup-runners', 'crew'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners?crew=1');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    enabled,
    staleTime: 60_000,
  });
  return data?.data ?? [];
}
