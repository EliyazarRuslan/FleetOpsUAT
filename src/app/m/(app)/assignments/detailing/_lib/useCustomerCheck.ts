import { useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import { submitCustomerReadingOrQueue } from '@/lib/offline/vehicleReading';
import { energyFor } from '@/lib/vehicleReadings';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import type { CustomerReadingPoint } from './detailingFormFlags';
import type { MarkedReading } from './markedReading';
import { saveErrorMessage, useMarkedFiling } from './useMarkedFiling';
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
  /** A reading was filed here — the vehicle section shows it as the job mileage. */
  onFiled: (km: number) => void;
  /** Where this visit reads the customer vehicle (customerReadingPoint). Absent = a collection visit. */
  point?: CustomerReadingPoint;
  /** Mileage and fuel this visit's vehicle-condition marking already holds for the customer vehicle. */
  marked?: MarkedReading | null;
}

/** What the check is called and filed as, per reading point. */
const POINT_TEXT = {
  collection: { checkpoint: 'COLLECTED', eyebrow: 'Collected · Customer vehicle', confirmLabel: 'Confirm collected' },
  return: { checkpoint: 'RETURN', eyebrow: 'Return · Customer vehicle', confirmLabel: 'Confirm return' },
} as const;

/**
 * Customer-vehicle check, asked where the vehicle changes hands with the
 * customer:
 *  - on the visit that collects it: at Collected, when the visit's Start read
 *    the replacement instead;
 *  - on the visit that hands it back (Ready To Return): at Return — Collected
 *    there is the pick-up from the workshop and asks nothing;
 *  - on a movement in between: never.
 * Completed Job / Submit fall back to it, so neither of those two visits ends
 * with the customer vehicle unread. `guard(action)` runs the action at once
 * when nothing is due, else opens the sheet and runs it once the reading is
 * filed; `guardCollected` is the same for the Collected press.
 * Exempt: recovery lane and rental legs (no customer-vehicle reading there).
 * A vehicle already marked on this visit is not asked again: the marking's
 * mileage and fuel are filed as the reading (no photo) and the action runs.
 * Spec: docs/superpowers/specs/2026-10-01-collected-delivered-readings-design.md
 */
export function useCustomerCheck(a: UseCustomerCheckArgs) {
  const [filedKm, setFiledKm] = useState<number | null>(null);
  const [filedFor, setFiledFor] = useState<number | null | undefined>(undefined);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileOnce = useMarkedFiling('customer-check');
  const point = a.point ?? 'collection';
  const text = POINT_TEXT[point === 'return' ? 'return' : 'collection'];

  // A reading filed here is for the visit it was filed on; a later visit starts clean.
  const read = filedFor === a.visitSeq && filedKm != null || a.readThisVisit;
  const exempt = point === 'none' || a.isRecoveryLane || a.rentalLegs.some(Boolean);
  const due = a.started && !read && a.vehicleNumber.trim() !== '' && !exempt;

  const guard = (action: () => void) => () => {
    if (!due) return action();
    if (a.marked) return void fileMarked(a.marked, action);
    setError('');
    setPending(() => action);
  };
  // On the return visit Collected is the pick-up from the workshop: the reading waits for Return.
  const guardCollected = (action: () => void) => (point === 'return' ? action : guard(action));

  function filed(km: number) {
    setFiledKm(km);
    setFiledFor(a.visitSeq);
    a.onFiled(km);
  }

  /** The marking already holds the reading: file it and go on. If it is refused, ask after all, with the reason. */
  async function fileMarked(marked: MarkedReading, action: () => void) {
    const outcome = await fileOnce(marked, (reading) => submitCustomerReadingOrQueue(a.assignmentId, text.checkpoint, reading, a.visitSeq));
    if (outcome.status === 'busy') return;
    if (outcome.status === 'refused') {
      setError(outcome.message);
      setPending(() => action);
      return;
    }
    filed(marked.odometer);
    action();
  }

  async function submit(check: DashboardCheck) {
    if (!pending || busy) return;
    setBusy(true);
    setError('');
    let saved = false;
    try {
      await submitCustomerReadingOrQueue(a.assignmentId, text.checkpoint, check.reading, a.visitSeq);
      const token = getMobileToken();
      if (token) {
        await uploadReadingPhoto(check.photo, token, a.vehicleNumber, a.assignmentId, check.reading.clientReadingId);
      }
      saved = true;
    } catch (err) {
      setError(saveErrorMessage(err));
    } finally {
      setBusy(false);
    }
    if (!saved) return;
    filed(check.reading.odometer);
    const action = pending;
    setPending(null);
    // Outside the try: a failure inside the gated action is its own error,
    // not a "could not save the check" (the check is filed).
    action();
  }

  const sheet = {
    isOpen: pending != null,
    onClose: () => setPending(null),
    eyebrow: text.eyebrow,
    vehicleNumber: a.vehicleNumber,
    energy: energyFor(a.fuelType),
    floorKm: a.service.last,
    floorLabel: 'the last servicing mileage',
    lastServiceKm: a.service.last,
    lastServiceDate: a.service.lastDate,
    nextServiceKm: a.service.next,
    previousKm: a.jobKm,
    previousLabel: 'Previous visit',
    confirmLabel: text.confirmLabel,
    busyLabel: 'Saving…',
    busy,
    serverError: error,
    onSubmit: (check: DashboardCheck) => void submit(check),
  };

  return { guard, guardCollected, sheet, due };
}
