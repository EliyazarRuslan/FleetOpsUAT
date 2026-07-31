'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { normalizeRootPlates, type ChainSummary } from '@/lib/replacementChain';

interface ChainsResponse {
  success: boolean;
  data: { chains: Record<string, ChainSummary> };
}

/**
 * Replacement chain history for a page of rows, in ONE request.
 *
 * Pass every root contract plate visible in the table; look the result up by
 * UPPERCASE plate. Roots with no recorded hop are absent from the map, so a
 * caller can render no chip without a second check. Never throws — a failed
 * lookup degrades to an empty map and the rows simply show no chain.
 */
export function useChainSummaries(rootVehicles: readonly (string | null | undefined)[]) {
  // Sorted + deduped so the query key is stable across re-sorts of the table.
  const roots = useMemo(() => normalizeRootPlates(rootVehicles).sort(), [rootVehicles]);

  const { data } = useQuery<ChainsResponse>({
    queryKey: ['replacement-chains', roots],
    enabled: roots.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements/chains?roots=${encodeURIComponent(roots.join(','))}`);
      if (!res.ok) throw new Error('Failed to load replacement chains');
      return res.json();
    },
  });

  return useMemo(
    () => new Map<string, ChainSummary>(Object.entries(data?.data?.chains ?? {})),
    [data],
  );
}
