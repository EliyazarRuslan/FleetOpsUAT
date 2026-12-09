'use client';

import { useQuery } from '@tanstack/react-query';
import { sameSubconName, type LimousineSubcon } from '@/lib/limousineSubconRates';
import { fetchEnvelope } from '../_lib/limoFetch';
import { SUBCONS_QUERY_KEY } from './useNewJobCosts';

/**
 * A saved Farm-Out source starts by name only (id ''): once the subcon list
 * loads it links to the Subcon Rates entry of the same name. Shared by the
 * New Job panel and the page (same query key, one fetch).
 */
export function useLinkedSubcon(subcon: LimousineSubcon | null): LimousineSubcon | null {
  const unlinked = Boolean(subcon && !subcon.id);
  const savedSubcons = useQuery<{ success: boolean; data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: () => fetchEnvelope('/api/limousine/subcons', 'Unable to load subcons'),
    enabled: unlinked,
  });
  if (!subcon || !unlinked) return subcon;
  return savedSubcons.data?.data?.find((row) => sameSubconName(row.name, subcon.name)) ?? subcon;
}
