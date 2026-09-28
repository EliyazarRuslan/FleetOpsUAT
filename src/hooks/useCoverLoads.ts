'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { normalizeRootPlates, type CoverLoad } from '@/lib/replacementChain';

interface LoadsResponse {
  success: boolean;
  data: { loads: Record<string, CoverLoad> };
}

/**
 * Open roots per cover vehicle for a page of plates, in ONE request — the
 * inverse of useChainSummaries. Look the result up by UPPERCASE plate; covers
 * holding nothing are absent. A failed lookup degrades to an empty map.
 */
export function useCoverLoads(coveringVehicles: readonly (string | null | undefined)[]) {
  const covers = useMemo(() => normalizeRootPlates(coveringVehicles).sort(), [coveringVehicles]);

  const { data } = useQuery<LoadsResponse>({
    queryKey: ['replacement-cover-loads', covers],
    enabled: covers.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements/chains?covers=${encodeURIComponent(covers.join(','))}`);
      if (!res.ok) throw new Error('Failed to load cover loads');
      return res.json();
    },
  });

  return useMemo(
    () => new Map<string, CoverLoad>(Object.entries(data?.data?.loads ?? {})),
    [data],
  );
}
