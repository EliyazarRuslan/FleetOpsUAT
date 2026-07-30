'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';

interface SlotCapacityResponse {
  success: boolean;
  data?: Record<string, number>;
}

export const SLOT_CAPACITIES_KEY = ['detailing-slot-capacities'];

/**
 * Effective per-slot capacities as Traffic has them set (/api/detailing/slots).
 * `undefined` while loading — callers fall back to the SLOT_META defaults so
 * the board never renders a capacity of zero.
 */
export function useSlotCapacities(): Record<string, number> | undefined {
  const { data } = useQuery<SlotCapacityResponse, Error, Record<string, number> | undefined>({
    queryKey: SLOT_CAPACITIES_KEY,
    queryFn: async () => {
      const res = await fetch('/api/detailing/slots');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    select: (json) => json.data,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return data;
}

/** Optimistically set one slot's capacity in the cache. Returns the previous
 *  snapshot so a failed PATCH can roll back. */
export function writeSlotCapacity(
  queryClient: QueryClient,
  slot: string,
  capacity: number,
): SlotCapacityResponse | undefined {
  const previous = queryClient.getQueryData<SlotCapacityResponse>(SLOT_CAPACITIES_KEY);
  queryClient.setQueryData<SlotCapacityResponse>(SLOT_CAPACITIES_KEY, (prev) =>
    prev?.data ? { ...prev, data: { ...prev.data, [slot]: capacity } } : prev,
  );
  return previous;
}

/** Restore a snapshot taken by {@link writeSlotCapacity}. */
export function restoreSlotCapacities(
  queryClient: QueryClient,
  snapshot: SlotCapacityResponse | undefined,
): void {
  if (snapshot) queryClient.setQueryData(SLOT_CAPACITIES_KEY, snapshot);
}
