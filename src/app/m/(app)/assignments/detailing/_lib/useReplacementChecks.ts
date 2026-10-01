import { useState } from 'react';
import { getMobileToken, MobileApiError } from '@/lib/mobile/client';
import { submitReplacementReadingOrQueue } from '@/lib/offline/vehicleReading';
import { energyFor } from '@/lib/vehicleReadings';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import { uploadReadingPhoto } from './uploadDetailingPhotos';

type Checkpoint = 'HANDOVER' | 'RETURN';

/** Card fields the replacement checks read (absent on older cached cards). */
export interface ReplacementCardFields {
  replacementHandoverKm?: number | null;
  replacementReturnDone?: boolean;
  replacementLastServicingMileage?: number | null;
  replacementLastServicingDate?: string | null;
  replacementNextServicingMileage?: number | null;
  /** This visit's Start already read the replacement — Delivered skips the handover check. */
  replacementReadAtStartThisVisit?: boolean;
}

interface UseReplacementChecksArgs {
  assignmentId: string;
  replacementVehicle: string;
  replacementFuelType: string;
  replacementDecision: string | null;
  isRecoveryLane: boolean;
  /** Open / Close / Open-Close Rental leg flags — the replacement there is a rental vehicle, not a loan. */
  rentalLegs: readonly boolean[];
  isReadyReturn: boolean;
  /** The job card's replacement fields (set by the page's prefill). */
  card: ReplacementCardFields;
}

/**
 * Replacement vehicle dashboard checks (spec 2026-09-30): HANDOVER before the
 * CCR's Completed Job / Submit, RETURN before Return / Submit on the Ready To
 * Return leg. `guard(action)` runs the action straight away when no check is
 * due, else opens the check sheet and runs the action once it is filed.
 * Exempt: no replacement, decision NONE, recovery lane, rental legs.
 */
/** The replacement fields of a job card, for the page's state. */
export function pickReplacementCard(card: ReplacementCardFields): ReplacementCardFields {
  return {
    replacementHandoverKm: card.replacementHandoverKm,
    replacementReturnDone: card.replacementReturnDone,
    replacementLastServicingMileage: card.replacementLastServicingMileage,
    replacementLastServicingDate: card.replacementLastServicingDate,
    replacementNextServicingMileage: card.replacementNextServicingMileage,
    replacementReadAtStartThisVisit: card.replacementReadAtStartThisVisit,
  };
}

/** Replacement loans get checked; no plate, decision NONE, recovery lane and rental legs do not. */
export function isReplacementTracked(a: Pick<UseReplacementChecksArgs, 'replacementVehicle' | 'replacementDecision' | 'isRecoveryLane' | 'rentalLegs'>): boolean {
  return a.replacementVehicle.trim() !== '' && a.replacementDecision !== 'NONE' && !a.isRecoveryLane && !a.rentalLegs.some(Boolean);
}

interface ServiceRecord { last: number | null; lastDate: string | null; next: number | null }

const POINT_TEXT: Record<Checkpoint, { eyebrow: string; confirm: string }> = {
  HANDOVER: { eyebrow: 'Replacement · Handover', confirm: 'Confirm handover' },
  RETURN: { eyebrow: 'Replacement · Return', confirm: 'Confirm return' },
};

/** Static sheet props for a checkpoint. RETURN is floored at the handover reading when there is one. */
export function checkSheetText(point: Checkpoint, handoverKm: number | null, service: ServiceRecord) {
  const fromHandover = point === 'RETURN' && handoverKm != null;
  return {
    eyebrow: POINT_TEXT[point].eyebrow,
    confirmLabel: POINT_TEXT[point].confirm,
    floorKm: fromHandover ? handoverKm : service.last,
    floorLabel: fromHandover ? 'the handover reading' : 'the last servicing mileage',
    lastServiceKm: service.last,
    lastServiceDate: service.lastDate,
    nextServiceKm: service.next,
    previousKm: handoverKm,
    previousLabel: 'At handover',
  };
}

export function useReplacementChecks(a: UseReplacementChecksArgs) {
  // Checks filed in this session override what the (possibly cached) card said.
  const [captured, setCaptured] = useState<{ handoverKm?: number; returned?: boolean }>({});
  const handoverKm = captured.handoverKm ?? a.card.replacementHandoverKm ?? null;
  const returnDone = captured.returned ?? a.card.replacementReturnDone ?? false;
  const [pending, setPending] = useState<{ checkpoint: Checkpoint; action: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const checkpoint: Checkpoint = a.isReadyReturn ? 'RETURN' : 'HANDOVER';
  const filed = checkpoint === 'HANDOVER' ? handoverKm != null : returnDone;
  const due = isReplacementTracked(a) && !filed;

  const guard = (action: () => void) => () => {
    if (!due) return action();
    setError('');
    setPending({ checkpoint, action });
  };
  // Delivered = the replacement changes hands. Ask for its HANDOVER check
  // there unless this visit's Start already read the replacement (the CCR
  // drove it out) — Completed Job still files the handover later (option A).
  const guardDelivery = (action: () => void) => () => {
    if (checkpoint !== 'HANDOVER' || a.card.replacementReadAtStartThisVisit) return action();
    return guard(action)();
  };

  async function submit(check: DashboardCheck) {
    if (!pending || busy) return;
    setBusy(true);
    setError('');
    try {
      await submitReplacementReadingOrQueue(a.assignmentId, pending.checkpoint, check.reading);
      const token = getMobileToken();
      if (token) {
        await uploadReadingPhoto(check.photo, token, a.replacementVehicle, a.assignmentId, check.reading.clientReadingId);
      }
      const odometer = check.reading.odometer;
      setCaptured((prev) => (pending.checkpoint === 'HANDOVER' ? { ...prev, handoverKm: odometer } : { ...prev, returned: true }));
      setPending(null);
      pending.action();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Could not save the dashboard check. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const service: ServiceRecord = {
    last: a.card.replacementLastServicingMileage ?? null,
    lastDate: a.card.replacementLastServicingDate ?? null,
    next: a.card.replacementNextServicingMileage ?? null,
  };
  const sheet = {
    ...checkSheetText(pending?.checkpoint ?? checkpoint, handoverKm, service),
    isOpen: pending != null,
    onClose: () => setPending(null),
    vehicleNumber: a.replacementVehicle,
    energy: energyFor(a.replacementFuelType),
    busyLabel: 'Saving…',
    busy,
    serverError: error,
    onSubmit: (check: DashboardCheck) => void submit(check),
  };

  return { guard, guardDelivery, sheet, tracked: isReplacementTracked(a) };
}
