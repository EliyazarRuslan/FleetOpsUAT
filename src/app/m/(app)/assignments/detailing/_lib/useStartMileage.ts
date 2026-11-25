import { useCallback, useState } from 'react';
import type { MileageInfo } from '../_components/mileage/MileageFields';

/** Card fields the odometer reads (absent on older cached cards). */
interface MileageCardFields {
  lastServicingMileage?: number | null;
  lastServicingDate?: string | null;
  nextServicingMileage?: number | null;
  currentMileage?: number | null;
}

/**
 * Odometer state for the detailing form's Start gate: the vehicle's fleet
 * service record and the job's latest reading (from the card), this visit's
 * Start reading, and the Start sheet's open flag. Kept out of the page so the
 * page stays the owner of the Start *flow* only.
 */
export function useStartMileage() {
  const [service, setService] = useState<{ last: number | null; lastDate: string | null; next: number | null }>(
    { last: null, lastDate: null, next: null },
  );
  const [jobKm, setJobKm] = useState<number | null>(null);
  const [visitKm, setVisitKm] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Stable — the page's prefill callback lists it without re-running.
  const hydrate = useCallback((card: MileageCardFields) => {
    setService({
      last: card.lastServicingMileage ?? null,
      lastDate: card.lastServicingDate ?? null,
      next: card.nextServicingMileage ?? null,
    });
    setJobKm(card.currentMileage ?? null);
  }, []);

  return {
    service,
    /** The job's latest reading — an earlier visit's, until this one starts. */
    jobKm,
    sheetOpen,
    openSheet: () => setSheetOpen(true),
    closeSheet: () => setSheetOpen(false),
    hydrate,
    /** A Start carrying `km` was sent or queued — it is now this visit's reading. */
    record(km: number | undefined) {
      if (km == null) return;
      setVisitKm(km);
      setJobKm(km);
      setSheetOpen(false);
    },
    /** Vehicle-section view: a new visit needs a fresh reading; once started, show it. */
    info(notStarted: boolean): MileageInfo {
      return {
        lastServiceKm: service.last,
        lastServiceDate: service.lastDate,
        nextServiceKm: service.next,
        currentKm: notStarted ? null : (visitKm ?? jobKm),
      };
    },
  };
}
