'use client';

import { useEffect, useEffectEvent, useRef, type Dispatch, type SetStateAction } from 'react';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { FormState, VehicleLookup } from '../_components/types';
import { usePlateLookup } from './usePlateLookup';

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
 * Returns the lookup so the page can show its read-only Workshop information.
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
