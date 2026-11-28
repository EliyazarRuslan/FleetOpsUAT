'use client';

import { useEffect, useEffectEvent, useRef } from 'react';
import type { ScopePair, VehicleLookup } from '../_components/types';

/**
 * The fleet record's workshop in the spelling of the workshop list
 * (Settings → Workshops), so the job reads the same as one picked from the
 * suggestions: an entry equal to it ignoring case, else the one entry that
 * starts with it ("Esteem" → "Esteem Autohaus"). With no single match the
 * fleet text is used as written. '' for no workshop.
 */
export function matchWorkshop(fleetWorkshop: string | null | undefined, workshops: readonly string[]): string {
  const wanted = (fleetWorkshop ?? '').trim();
  if (!wanted) return '';
  const key = wanted.toUpperCase();
  const exact = workshops.find((w) => w.trim().toUpperCase() === key);
  if (exact) return exact.trim();
  const starts = workshops.filter((w) => w.trim().toUpperCase().startsWith(key));
  return starts.length === 1 ? starts[0].trim() : wanted;
}

/**
 * Puts the vehicle's fleet workshop in the first Workshop box once the plate
 * is looked up. Like the other autofills it never overwrites the SRT: the box
 * is filled only while empty or still holding the previous plate's workshop,
 * and a plate with no workshop (or unknown) clears only what was autofilled.
 * Online only — the offline fleet cache carries no workshop.
 */
export function useWorkshopAutofill(
  fleet: VehicleLookup | null | undefined,
  setPairs: (updater: (prev: ScopePair[]) => ScopePair[]) => void,
  workshops: readonly string[],
): void {
  const lastAutofill = useRef('');
  const applyWorkshop = useEffectEvent((incoming: string) => {
    const previous = lastAutofill.current;
    lastAutofill.current = incoming;
    setPairs((prev) => {
      const first = prev[0] ?? { workshop: '', scope: '' };
      const untouched = first.workshop.trim() === '' || first.workshop === previous;
      if (!untouched || first.workshop === incoming) return prev;
      return [{ ...first, workshop: incoming }, ...prev.slice(1)];
    });
  });

  const incoming = fleet === undefined ? undefined : matchWorkshop(fleet?.workshop, workshops);
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent, react-doctor/no-pass-live-state-to-parent -- deliberate controlled-form prefill: the page owns the Workshop & Job Scope pairs and this only fills an untouched first workshop from the fleet lookup
    if (incoming !== undefined) applyWorkshop(incoming);
  }, [incoming]);
}
