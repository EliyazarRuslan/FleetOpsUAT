'use client';

import { useEffect, useEffectEvent, useRef, type Dispatch, type SetStateAction } from 'react';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { BreakdownFormState } from '@/components/mobile/breakdown/types';
import type { WorkshopInfo } from '@/lib/mobile/workshopInfo';
import { usePlateLookup } from '../../../recoveries/new/_lib/usePlateLookup';

const FILLED = ['model', 'company'] as const;
type FilledKey = (typeof FILLED)[number];

interface BreakdownAutofillOptions {
  online: boolean;
  lookupPlate: (plate: string) => FleetPlateSummary | undefined;
  /** A filed (read-only) report is shown as filed — nothing is filled. */
  locked: boolean;
}

export interface BreakdownAutofill {
  /** The Replacement Vehicle's model, shown under its plate (display only). */
  replacementModel: string | null;
  /** The vehicle's read-only Workshop information, once looked up online. */
  workshopInfo: WorkshopInfo | null;
  /** The typed Vehicle Number was found (live or in the offline cache). */
  plateFound: boolean;
}

/**
 * Fleet autofill for the runner Breakdown report — the same debounced plate
 * lookup as the New Recovery Job form. The Vehicle Number fills Model and
 * Company; offline only the model, from the cached fleet-plate snapshot.
 * Workshop is never filled: the SRT picks it from the nature of the
 * breakdown, reading the Workshop information this returns.
 *
 * A field is written only while the SRT hasn't typed their own: it is empty
 * or still holds the previous lookup's value. Values the job card or the
 * CCE's prefill put there are kept.
 *
 * Also returns the Replacement Vehicle's model (fleet listing, else
 * Replacement Pool / Vehicle Availability) for display — the report has no
 * field for it.
 */
export function useBreakdownAutofill(
  state: BreakdownFormState,
  setState: Dispatch<SetStateAction<BreakdownFormState>>,
  { online, lookupPlate, locked }: BreakdownAutofillOptions,
): BreakdownAutofill {
  const fleet = usePlateLookup(state.vehicleNumber, online, lookupPlate);
  const replacementPlate = state.replacementNeeded === true ? state.replacementVehicle : '';
  const replacement = usePlateLookup(replacementPlate, online, lookupPlate);

  const lastAutofill = useRef<Record<FilledKey, string>>({ model: '', company: '' });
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
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns BreakdownFormState and this only patches untouched fields from the debounced fleet lookup, as the New Recovery Job autofill does
    if (found) applyFleet({ model, company });
  }, [found, model, company]);

  return {
    replacementModel: replacementPlate.trim() === '' ? null : (replacement?.vehicleModel ?? null),
    workshopInfo: fleet?.info ?? null,
    plateFound: Boolean(fleet),
  };
}
