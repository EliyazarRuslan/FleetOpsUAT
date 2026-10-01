import { useState } from 'react';
import { getMobileToken, MobileApiError } from '@/lib/mobile/client';
import { submitCustomerReadingOrQueue } from '@/lib/offline/vehicleReading';
import { energyFor } from '@/lib/vehicleReadings';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import { uploadReadingPhoto } from './uploadDetailingPhotos';

interface ServiceRecord { last: number | null; lastDate: string | null; next: number | null }

interface UseCustomerCheckArgs {
  assignmentId: string;
  vehicleNumber: string;
  fuelType: string;
  service: ServiceRecord;
  /** The job's latest customer reading (an earlier visit's) — context tile. */
  jobKm: number | null;
  /** The current visit's stable pair seq (null on a legacy job without pairs). */
  visitSeq: number | null;
  /** This visit already has a customer reading (card, or this session's Start read the customer vehicle). */
  readThisVisit: boolean;
  /** The visit has started — before that, nothing it gates can be pressed. */
  started: boolean;
  isRecoveryLane: boolean;
  rentalLegs: readonly boolean[];
  /** A COLLECTED reading was filed — the vehicle section shows it as the job mileage. */
  onFiled: (km: number) => void;
}

/**
 * Customer-vehicle check when the CCR takes the customer vehicle mid-visit
 * (Collected), for a visit whose Start read the replacement instead. Also
 * the Completed Job / Submit fallback, so no visit ends with the customer
 * vehicle unread. `guard(action)` runs the action at once when nothing is
 * due, else opens the sheet and runs it once the reading is filed.
 * Exempt: recovery lane and rental legs (no customer-vehicle reading there).
 * Spec: docs/superpowers/specs/2026-10-01-collected-delivered-readings-design.md
 */
export function useCustomerCheck(a: UseCustomerCheckArgs) {
  const [filedKm, setFiledKm] = useState<number | null>(null);
  const [filedFor, setFiledFor] = useState<number | null | undefined>(undefined);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // A reading filed here is for the visit it was filed on; a later visit starts clean.
  const read = filedFor === a.visitSeq && filedKm != null || a.readThisVisit;
  const due = a.started && !read && a.vehicleNumber.trim() !== '' && !a.isRecoveryLane && !a.rentalLegs.some(Boolean);

  const guard = (action: () => void) => () => {
    if (!due) return action();
    setError('');
    setPending(() => action);
  };

  async function submit(check: DashboardCheck) {
    if (!pending || busy) return;
    setBusy(true);
    setError('');
    try {
      await submitCustomerReadingOrQueue(a.assignmentId, check.reading, a.visitSeq);
      const token = getMobileToken();
      if (token) {
        await uploadReadingPhoto(check.photo, token, a.vehicleNumber, a.assignmentId, check.reading.clientReadingId);
      }
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Could not save the dashboard check. Please try again.');
      setBusy(false);
      return;
    }
    setBusy(false);
    setFiledKm(check.reading.odometer);
    setFiledFor(a.visitSeq);
    a.onFiled(check.reading.odometer);
    const action = pending;
    setPending(null);
    // Outside the try: a failure inside the gated action is its own error,
    // not a "could not save the check" (the check is filed).
    action();
  }

  const sheet = {
    isOpen: pending != null,
    onClose: () => setPending(null),
    eyebrow: 'Collected · Customer vehicle',
    vehicleNumber: a.vehicleNumber,
    energy: energyFor(a.fuelType),
    floorKm: a.service.last,
    floorLabel: 'the last servicing mileage',
    lastServiceKm: a.service.last,
    lastServiceDate: a.service.lastDate,
    nextServiceKm: a.service.next,
    previousKm: a.jobKm,
    previousLabel: 'Previous visit',
    confirmLabel: 'Confirm collected',
    busyLabel: 'Saving…',
    busy,
    serverError: error,
    onSubmit: (check: DashboardCheck) => void submit(check),
  };

  return { guard, sheet, due };
}
