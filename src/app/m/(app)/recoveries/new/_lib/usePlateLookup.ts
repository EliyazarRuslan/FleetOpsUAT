'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { VehicleLookup } from '../_components/types';

/** The offline cache only knows plate + model (see `FleetPlateSummary` — no
 *  customer/company data is persisted). A cache hit fills those two fields;
 *  company / customer name / OBU / fuel / workshop stay blank until a live
 *  lookup (online) fills them in — same as an unknown plate today. */
function toOfflineLookup(summary: FleetPlateSummary | undefined): VehicleLookup | null {
  if (!summary) return null;
  return {
    vehicleNumber: summary.vehicleNumber,
    vehicleModel: summary.vehicleModel,
    company: null,
    customerName: null,
    obuNumber: null,
    fuelType: null,
    workshop: null,
  };
}

/**
 * The fleet record for a typed plate: looked up 400 ms after typing stops,
 * live when online, from the cached fleet-plate snapshot (`useFleetPlates`)
 * offline or when the live lookup errors. `undefined` while the plate is too
 * short to look up; `null` when the plate is unknown.
 *
 * Shared by the New Recovery Job form and the runner Breakdown report form.
 */
export function usePlateLookup(
  plateInput: string,
  online: boolean,
  lookupPlate: (plate: string) => FleetPlateSummary | undefined,
): VehicleLookup | null | undefined {
  const [plateQuery, setPlateQuery] = useState('');
  useEffect(() => {
    const plate = plateInput.trim().toUpperCase();
    const timer = setTimeout(() => setPlateQuery(plate), 400);
    return () => clearTimeout(timer);
  }, [plateInput]);

  const { data: fleetOnline, isError } = useQuery<VehicleLookup | null, Error>({
    queryKey: ['mobile-vehicle-lookup', plateQuery],
    queryFn: ({ signal }) =>
      mobileApi.get<VehicleLookup | null>(
        `/api/mobile/vehicle-lookup?plate=${encodeURIComponent(plateQuery)}`,
        signal,
      ),
    enabled: online && plateQuery.length >= 4,
    staleTime: 60 * 1000,
  });

  if (plateQuery.length < 4) return undefined;
  return online && !isError ? fleetOnline : toOfflineLookup(lookupPlate(plateQuery));
}
