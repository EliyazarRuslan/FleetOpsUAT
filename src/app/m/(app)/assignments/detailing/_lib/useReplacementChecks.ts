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
  };
}

export function useReplacementChecks(a: UseReplacementChecksArgs) {
  // Checks filed in this session override what the (possibly cached) card said.
  const [captured, setCaptured] = useState<{ handoverKm?: number; returned?: boolean }>({});
  const handoverKm = captured.handoverKm ?? a.card.replacementHandoverKm ?? null;
  const returnDone = captured.returned ?? a.card.replacementReturnDone ?? false;
  const service = {
    last: a.card.replacementLastServicingMileage ?? null,
    lastDate: a.card.replacementLastServicingDate ?? null,
    next: a.card.replacementNextServicingMileage ?? null,
  };
  const [pending, setPending] = useState<{ checkpoint: Checkpoint; action: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const tracked =
    a.replacementVehicle.trim() !== '' &&
    a.replacementDecision !== 'NONE' &&
    !a.isRecoveryLane &&
    !a.rentalLegs.some(Boolean);
  const checkpoint: Checkpoint = a.isReadyReturn ? 'RETURN' : 'HANDOVER';
  const due = tracked && (checkpoint === 'HANDOVER' ? handoverKm == null : !returnDone);

  const guard = (action: () => void) => () => {
    if (!due) {
      action();
      return;
    }
    setError('');
    setPending({ checkpoint, action });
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
      const { action } = pending;
      setPending(null);
      action();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Could not save the dashboard check. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const point = pending?.checkpoint ?? checkpoint;
  const sheet = {
        isOpen: pending != null,
        onClose: () => setPending(null),
        eyebrow: point === 'HANDOVER' ? 'Replacement · Handover' : 'Replacement · Return',
        vehicleNumber: a.replacementVehicle,
        energy: energyFor(a.replacementFuelType),
        floorKm: point === 'RETURN' && handoverKm != null ? handoverKm : service.last,
        floorLabel:
          point === 'RETURN' && handoverKm != null ? 'the handover reading' : 'the last servicing mileage',
        lastServiceKm: service.last,
        lastServiceDate: service.lastDate,
        nextServiceKm: service.next,
        previousKm: handoverKm,
        previousLabel: 'At handover',
        confirmLabel: point === 'HANDOVER' ? 'Confirm handover' : 'Confirm return',
        busyLabel: 'Saving…',
        busy,
        serverError: error,
        onSubmit: (check: DashboardCheck) => void submit(check),
      };

  return { guard, sheet };
}
