import { useCallback, useState } from 'react';
import { formatKm, parseMileage, validateCurrentMileage } from '@/lib/mileage';
import type { MileageRejection } from '@/lib/mobile/mileageRejection';
import type { EditableMileage, MileageInfo } from '../_components/mileage/MileageFields';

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
  /** Recovery lane: the Current Mileage the SRT types into the Vehicle section (digits only). */
  const [typedKm, setTypedKm] = useState('');
  const [typedError, setTypedError] = useState<string | undefined>(undefined);

  // Stable — the page's prefill callback lists it without re-running.
  const hydrate = useCallback((card: MileageCardFields) => {
    setService({
      last: card.lastServicingMileage ?? null,
      lastDate: card.lastServicingDate ?? null,
      next: card.nextServicingMileage ?? null,
    });
    setJobKm(card.currentMileage ?? null);
    setTypedKm(card.currentMileage != null ? String(card.currentMileage) : '');
  }, []);

  return {
    service,
    /** The job's latest reading — an earlier visit's, until this one starts. */
    jobKm,
    sheetOpen,
    openSheet: () => setSheetOpen(true),
    closeSheet: () => setSheetOpen(false),
    hydrate,
    /** Recovery-lane Vehicle-section field props (digits only; error from the last check). */
    editable(): EditableMileage {
      return {
        value: typedKm,
        error: typedError,
        onChange: (raw: string) => {
          setTypedKm(raw.replace(/\D/g, '').slice(0, 7));
          setTypedError(undefined);
        },
      };
    },
    /** Validate the typed reading before Save / Submit — blank is allowed (km null). */
    checkTyped(): { ok: boolean; km: number | null } {
      if (!typedKm.trim()) {
        setTypedError(undefined);
        return { ok: true, km: null };
      }
      const error = validateCurrentMileage(typedKm, service.last);
      setTypedError(error ?? undefined);
      return error ? { ok: false, km: null } : { ok: true, km: parseMileage(typedKm) };
    },
    /**
     * The server refused the typed reading (400 `MILEAGE_BELOW_SERVICE`,
     * live or on a queued replay): put the refused value back in the field,
     * flag it, and adopt the server's floor when the card's is lower so a
     * re-entry below it is caught before sending again.
     */
    flagRejected(r: MileageRejection) {
      if (r.currentKm != null) setTypedKm(String(r.currentKm));
      const floor = r.floorKm;
      if (floor != null) setService((s) => (s.last != null && s.last >= floor ? s : { ...s, last: floor }));
      setTypedError(
        floor != null
          ? `Cannot be less than the last servicing mileage (${formatKm(floor)} km).`
          : 'Below the last servicing mileage. Correct it and resubmit.',
      );
    },
    /** A Start carrying `km` was sent or queued — it is now this visit's reading. */
    record(km: number | undefined) {
      if (km == null) return;
      setVisitKm(km);
      setJobKm(km);
      setTypedKm(String(km));
      setSheetOpen(false);
    },
    /** Vehicle-section view: a new visit needs a fresh reading; once started, show it. */
    info(notStarted: boolean, typed = false): MileageInfo {
      return {
        lastServiceKm: service.last,
        lastServiceDate: service.lastDate,
        nextServiceKm: service.next,
        // Typed (recovery lane): the gauge follows what is in the field.
        currentKm: typed ? parseMileage(typedKm) : notStarted ? null : (visitKm ?? jobKm),
      };
    },
  };
}
