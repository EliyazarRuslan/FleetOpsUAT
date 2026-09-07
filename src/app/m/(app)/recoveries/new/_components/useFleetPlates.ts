'use client';

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { VehicleLookup } from './types';

/** Cache the plate snapshot for hours, not the usual 60 s lookup window —
 *  it backs offline autofill and validation, not a live server check. */
const STALE_MS = 6 * 60 * 60 * 1000;
const GC_MS = 24 * 60 * 60 * 1000;

export interface UseFleetPlatesResult {
  plates: VehicleLookup[];
  /** Fleet-master snapshot for a plate, or `undefined` when it's not on the cached list. */
  lookup: (plate: string) => VehicleLookup | undefined;
}

/**
 * Full active-plate list from `/api/mobile/fleet-plates`, persisted through
 * the React Query cache (`mobile-fleet-plates` is allowlisted in
 * `queryPersistence.ts`) so it survives a cold start offline.
 *
 * Backs the New Recovery Job form's offline autofill and plate validation —
 * the per-plate `/vehicle-lookup` endpoint needs a live connection, this
 * snapshot doesn't.
 */
export function useFleetPlates(): UseFleetPlatesResult {
  const { data: plates = [] } = useQuery<VehicleLookup[], Error>({
    queryKey: ['mobile-fleet-plates'],
    queryFn: ({ signal }) => mobileApi.get<VehicleLookup[]>('/api/mobile/fleet-plates', signal),
    staleTime: STALE_MS,
    gcTime: GC_MS,
  });

  const byPlate = useMemo(() => {
    const map = new Map<string, VehicleLookup>();
    for (const entry of plates) {
      if (entry.vehicleNumber) map.set(entry.vehicleNumber.toUpperCase(), entry);
    }
    return map;
  }, [plates]);

  const lookup = useCallback(
    (plate: string) => byPlate.get(plate.trim().toUpperCase()),
    [byPlate],
  );

  return { plates, lookup };
}
