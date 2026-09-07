'use client';

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';

/** Cache the plate snapshot for hours, not the usual 60 s lookup window —
 *  it backs offline autofill and validation, not a live server check. */
const STALE_MS = 6 * 60 * 60 * 1000;
const GC_MS = 24 * 60 * 60 * 1000;

/** Stable empty array so `plates` doesn't change identity on every render
 *  before the query resolves — a fresh `[]` literal in a default value would
 *  re-run the `byPlate` memo on every render while loading. */
const EMPTY_PLATES: readonly FleetPlateSummary[] = [];

/** `GET /api/mobile/fleet-plates` response shape — see the route for why this
 *  carries no person/company field (this payload is persisted to disk).
 *  `returned` is rows actually fetched (`plates.length`), not a true fleet
 *  count. */
interface FleetPlatesResponse {
  plates: FleetPlateSummary[];
  returned: number;
  truncated: boolean;
}

export interface UseFleetPlatesResult {
  plates: readonly FleetPlateSummary[];
  /** Cached plate + model, or `undefined` when it's not on the cached list.
   *  No customer/company data — see `FleetPlateSummary`. */
  lookup: (plate: string) => FleetPlateSummary | undefined;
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
  const { data } = useQuery<FleetPlatesResponse, Error>({
    queryKey: ['mobile-fleet-plates'],
    queryFn: async ({ signal }) => {
      const response = await mobileApi.get<FleetPlatesResponse>('/api/mobile/fleet-plates', signal);
      if (response.truncated) {
        // Not surfaced to the runner today — just a canary so a fleet that
        // outgrows the row cap doesn't silently ship an incomplete offline
        // cache unnoticed.
        console.warn(
          `[fleet plates] server truncated the list at ${response.returned} rows — the offline cache may be missing plates`,
        );
      }
      return response;
    },
    staleTime: STALE_MS,
    gcTime: GC_MS,
  });

  const plates = data?.plates ?? EMPTY_PLATES;

  const byPlate = useMemo(() => {
    const map = new Map<string, FleetPlateSummary>();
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
