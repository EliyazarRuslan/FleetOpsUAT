'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import type { FleetInfo } from '../_components/FleetRecordRails';
import type { LookupState } from '../_components/create-job/VehicleSection';

type FleetLookupData = { vehicleModel: string | null; company: string | null; cce: string | null } & FleetInfo;

/** Empty-only fill from the fleet record (never clobbers what the user typed). */
function fillFromFleet(f: Record<string, string>, d: FleetLookupData, breakdownFlow: boolean): Record<string, string> {
  return {
    ...f,
    ...(d.vehicleModel && !f.vehicleModel?.trim() ? { vehicleModel: d.vehicleModel } : {}),
    ...(d.company && !f.company?.trim() ? { company: d.company } : {}),
    // Breakdown flow: Job PIC is a CCR/SRT pick, never the fleet CCE.
    ...(d.cce && !breakdownFlow ? { jobPic: d.cce } : {}),
  };
}

/**
 * Add job fleet autofill: when a plate is picked, pull the vehicle's fleet
 * record, fill empty fields and expose it for the Contract / servicing rails.
 */
export function useFleetAutofill(setForm: Dispatch<SetStateAction<Record<string, string>>>, breakdownFlow: boolean) {
  const [lookupState, setLookupState] = useState<LookupState>('idle');
  const [fleetInfo, setFleetInfo] = useState<FleetInfo | null>(null);

  async function lookupVehicle(plateRaw: string) {
    const plate = plateRaw.trim().toUpperCase();
    if (!plate) return;
    setLookupState('loading');
    try {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      const json = res.ok ? await res.json() : null;
      if (!json?.success || !json.data) { setLookupState('miss'); setFleetInfo(null); return; }
      const d = json.data as FleetLookupData;
      setFleetInfo(d);
      setForm((f) => fillFromFleet(f, d, breakdownFlow));
      setLookupState('hit');
    } catch (err) {
      console.error('[add job] fleet lookup failed:', err);
      setLookupState('miss');
    }
  }

  return { lookupState, fleetInfo, lookupVehicle };
}
