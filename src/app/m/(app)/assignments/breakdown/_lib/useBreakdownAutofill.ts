'use client';

import { useEffect, useEffectEvent, useRef, type Dispatch, type SetStateAction } from 'react';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { BreakdownFormState } from '@/components/mobile/breakdown/types';
import { usePlateLookup } from '../../../recoveries/new/_lib/usePlateLookup';
import { matchWorkshop } from '../../../recoveries/new/_lib/useWorkshopAutofill';

const FILLED = ['model', 'company', 'workshop'] as const;
type FilledKey = (typeof FILLED)[number];

interface BreakdownAutofillOptions {
  online: boolean;
  lookupPlate: (plate: string) => FleetPlateSummary | undefined;
  /** Settings → Workshops, so a fleet workshop takes the list's spelling. */
  workshops: readonly string[];
  /** A filed (read-only) report is shown as filed — nothing is filled. */
  locked: boolean;
}

/**
 * Fleet autofill for the runner Breakdown report — the same debounced plate
 * lookup as the New Recovery Job form. The Vehicle Number fills Model,
 * Company and Workshop (the fleet record's workshop, in the workshop list's
 * spelling); offline only the model, from the cached fleet-plate snapshot.
 *
 * A field is written only while the SRT hasn't typed their own: it is empty
 * or still holds the previous lookup's value. Values the job card or the
 * CCE's prefill put there are kept.
 *
 * Returns the Replacement Vehicle's model (fleet listing, else Replacement
 * Pool / Vehicle Availability) for display — the report has no field for it.
 */
export function useBreakdownAutofill(
  state: BreakdownFormState,
  setState: Dispatch<SetStateAction<BreakdownFormState>>,
  { online, lookupPlate, workshops, locked }: BreakdownAutofillOptions,
): string | null {
  const fleet = usePlateLookup(state.vehicleNumber, online, lookupPlate);
  const replacementPlate = state.replacementNeeded === true ? state.replacementVehicle : '';
  const replacement = usePlateLookup(replacementPlate, online, lookupPlate);

  const lastAutofill = useRef<Record<FilledKey, string>>({ model: '', company: '', workshop: '' });
  // Effect event: reads the latest form without re-running on every keystroke.
  const applyFleet = useEffectEvent((incoming: Record<FilledKey, string>) => {
    if (locked) return;
    const auto = lastAutofill.current;
    const patch: Partial<Record<FilledKey, string>> = {};
    for (const key of FILLED) {
      if (state[key].trim() !== '' && state[key] !== auto[key]) continue;
      auto[key] = incoming[key];
      if (state[key] !== incoming[key]) patch[key] = incoming[key];
    }
    if (Object.keys(patch).length > 0) setState((prev) => ({ ...prev, ...patch }));
  });

  // Plain strings (not an object) so the effect runs only when a value changes.
  const found = fleet !== undefined;
  const model = fleet?.vehicleModel ?? '';
  const company = fleet?.company ?? '';
  const workshop = found ? matchWorkshop(fleet?.workshop, workshops) : '';
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns BreakdownFormState and this only patches untouched fields from the debounced fleet lookup, as the New Recovery Job autofill does
    if (found) applyFleet({ model, company, workshop });
  }, [found, model, company, workshop]);

  return replacementPlate.trim() === '' ? null : (replacement?.vehicleModel ?? null);
}
