'use client';

import { useEffect, useEffectEvent, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { FormState, VehicleLookup } from '../_components/types';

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
 */
function usePlateLookup(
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

/**
 * Fleet autofill — typing a plate looks it up (debounced) and fills model /
 * company / PIC contract holder plus the read-only OBU + fuel pair. Editable
 * fields are only written when the user hasn't touched them: a field is
 * overwritten when it is empty or still holds the previous lookup's value.
 *
 * Offline (or when the live lookup errors), the debounced plate is resolved
 * from the cached fleet-plate snapshot (`useFleetPlates`) instead — but that
 * cache holds no customer/company data (see `FleetPlateSummary`), so only
 * plate + model autofill offline; the PII fields fill in once back online.
 *
 * Returns the lookup so the page can also take the fleet workshop from it.
 */
export function useFleetAutofill(
  form: FormState,
  setForm: Dispatch<SetStateAction<FormState>>,
  online: boolean,
  lookupPlate: (plate: string) => FleetPlateSummary | undefined,
): VehicleLookup | null | undefined {
  const fleet = usePlateLookup(form.vehicleNumber, online, lookupPlate);

  const lastAutofill = useRef({ vehicleModel: '', company: '', customerName: '' });
  // Effect event: reads the latest form without re-running the effect on every
  // keystroke, and keeps the setForm updater pure (bookkeeping happens here).
  // `null` means the plate is not in the fleet master, which clears whatever
  // the previous plate autofilled.
  const applyFleet = useEffectEvent((data: VehicleLookup | null) => {
    const auto = lastAutofill.current;
    const patch: Partial<FormState> = {};
    for (const key of ['vehicleModel', 'company', 'customerName'] as const) {
      const incoming = data?.[key] ?? '';
      if (form[key].trim() === '' || form[key] === auto[key]) {
        patch[key] = incoming;
        auto[key] = incoming;
      }
    }
    // OBU + fuel type are display-only mirrors of the fleet record — nothing
    // types into them, so they always follow the lookup.
    for (const key of ['obuNumber', 'fuelType'] as const) {
      const incoming = data?.[key] ?? '';
      if (form[key] !== incoming) patch[key] = incoming;
    }
    if (Object.keys(patch).length > 0) setForm((prev) => ({ ...prev, ...patch }));
  });

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns FormState by design and this hook only patches untouched fields from the debounced fleet lookup; splitting field ownership into the hook would fork the form state
    if (fleet !== undefined) applyFleet(fleet);
  }, [fleet]);

  return fleet;
}

/**
 * Replacement Model autofill — the same debounced lookup on the Replacement
 * Vehicle plate (fleet listing, else the Replacement Pool / Vehicle
 * Availability model; offline the cached snapshot). The model is written only
 * while the SRT hasn't typed their own: the box is empty or still holds the
 * previous lookup's model. Clearing the plate clears an autofilled model.
 */
export function useReplacementModelAutofill(
  form: FormState,
  setForm: Dispatch<SetStateAction<FormState>>,
  online: boolean,
  lookupPlate: (plate: string) => FleetPlateSummary | undefined,
): void {
  const replacement = usePlateLookup(form.replacementVehicle, online, lookupPlate);
  const plateCleared = form.replacementVehicle.trim() === '';

  const lastAutofill = useRef('');
  const applyModel = useEffectEvent((incoming: string) => {
    const current = form.replacementVehicleModel;
    if (current.trim() !== '' && current !== lastAutofill.current) return;
    lastAutofill.current = incoming;
    if (current !== incoming) setForm((prev) => ({ ...prev, replacementVehicleModel: incoming }));
  });

  // '' clears an autofilled model with the plate; undefined = nothing to apply yet.
  const incoming = plateCleared ? '' : replacement === undefined ? undefined : (replacement?.vehicleModel ?? '');
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill, as useFleetAutofill above: only an untouched Replacement Model follows the lookup
    if (incoming !== undefined) applyModel(incoming);
  }, [incoming]);
}
