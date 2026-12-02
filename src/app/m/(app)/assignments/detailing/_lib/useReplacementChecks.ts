import { useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import { submitReplacementReadingOrQueue } from '@/lib/offline/vehicleReading';
import { energyFor } from '@/lib/vehicleReadings';
import type { BackToBackChoice, DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import type { MarkedReading } from './markedReading';
import { saveErrorMessage, useMarkedFiling } from './useMarkedFiling';
import { uploadReadingPhoto } from './uploadDetailingPhotos';

type Checkpoint = 'HANDOVER' | 'RETURN';

/** What a guarded action learns when it finally runs. */
export interface GuardedActionOptions {
  /** Send `replacementStaysOut: true` in the request body — the replacement
   *  stays with the customer on this visit (card said so, or the CCR declared
   *  it on the RETURN sheet). Handed to the action explicitly because the
   *  action's closure predates the declaration. */
  replacementStaysOut: boolean;
}
export type GuardedAction = (opts: GuardedActionOptions) => void;

/** Card fields the replacement checks read (absent on older cached cards). */
export interface ReplacementCardFields {
  replacementHandoverKm?: number | null;
  replacementReturnDone?: boolean;
  replacementLastServicingMileage?: number | null;
  replacementLastServicingDate?: string | null;
  replacementNextServicingMileage?: number | null;
  /** This visit's Start already read the replacement — Delivered skips the handover check. */
  replacementReadAtStartThisVisit?: boolean;
  /** This visit was (or is being) closed with "Replacement stays with customer" — no RETURN check. */
  replacementKeptThisVisit?: boolean;
}

interface UseReplacementChecksArgs {
  assignmentId: string;
  replacementVehicle: string;
  replacementFuelType: string;
  replacementDecision: string | null;
  /** Open / Close / Open-Close Rental leg flags — the replacement there is a rental vehicle, not a loan. */
  rentalLegs: readonly boolean[];
  isReadyReturn: boolean;
  /** The card already says the replacement stays with the customer on this
   *  visit (pair.replacementKeptAt) — the RETURN check is not asked. */
  replacementStaysOut: boolean;
  /** The job card's replacement fields (set by the page's prefill). */
  card: ReplacementCardFields;
  /** Mileage and fuel this visit's vehicle-condition marking already holds for the replacement. */
  marked?: MarkedReading | null;
  /** Back-To-Back: the RETURN sheet's third choice (null / absent = not offered). */
  backToBack?: BackToBackChoice | null;
  /** The Back-To-Back sheet is open over the held check: hide this sheet, keep the held action. */
  sheetHidden?: boolean;
  /**
   * Back-To-Back B job: the replacement (A) went out on the parent job and is
   * with the customer — no HANDOVER check or arrival prompt here. Its RETURN
   * is still checked on the visit that brings it back.
   */
  handedOutElsewhere?: boolean;
}

/**
 * Replacement vehicle dashboard checks (spec 2026-09-30): HANDOVER before the
 * CCR's Completed Job / Submit, RETURN before Return / Submit on the Ready To
 * Return leg. `guard(action)` runs the action straight away when no check is
 * due, else opens the check sheet and runs the action once it is filed.
 * Exempt: no replacement, decision NONE, recovery lane, rental legs.
 * A replacement already marked on this visit is not asked again: the marking's
 * mileage and fuel are filed as the due check (no photo) and the action runs.
 *
 * RETURN has an escape hatch: the CCR may declare the replacement STAYS with
 * the customer on this visit (`declareReplacementStaysOut`) — the held action
 * runs without a reading, told `replacementStaysOut: true` so its request
 * body carries the flag and the pair is stamped. The check is asked again on the visit that brings
 * the replacement back (the stamp is per pair; rpl_return_done stays false).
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
    replacementKeptThisVisit: card.replacementKeptThisVisit,
  };
}

/** Replacement loans get checked (recovery lane too); no plate, decision NONE and rental legs do not. */
export function isReplacementTracked(a: Pick<UseReplacementChecksArgs, 'replacementVehicle' | 'replacementDecision' | 'rentalLegs'>): boolean {
  return a.replacementVehicle.trim() !== '' && a.replacementDecision !== 'NONE' && !a.rentalLegs.some(Boolean);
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

/** Is the check for `point` already satisfied? RETURN is also satisfied by
 *  the replacement staying with the customer on this visit. */
export function isCheckFiled(point: Checkpoint, s: { handoverKm: number | null; returnDone: boolean; replacementStaysOut: boolean }): boolean {
  if (point === 'HANDOVER') return s.handoverKm != null;
  return s.returnDone || s.replacementStaysOut;
}

/**
 * Where the checks stand: which one the visit is at, whether it is still due,
 * and whether the on-arrival prompt is offered. Checks filed in this session
 * override what the (possibly cached) card said. The arrival prompt is not
 * offered once the replacement is marked — Delivered / Completed Job file that reading.
 */
function checksNow(a: UseReplacementChecksArgs, captured: { handoverKm?: number; returned?: boolean }, declaredStaysOut: boolean) {
  const handoverKm = captured.handoverKm ?? a.card.replacementHandoverKm ?? null;
  const returnDone = captured.returned ?? a.card.replacementReturnDone ?? false;
  const replacementStaysOut = a.replacementStaysOut || declaredStaysOut;
  const checkpoint: Checkpoint = a.isReadyReturn ? 'RETURN' : 'HANDOVER';
  // A B job never hands A over (A went out on the parent job): only its RETURN is checked.
  const tracked = isReplacementTracked(a) && !(a.handedOutElsewhere === true && checkpoint === 'HANDOVER');
  return {
    handoverKm,
    replacementStaysOut,
    checkpoint,
    due: tracked && !isCheckFiled(checkpoint, { handoverKm, returnDone, replacementStaysOut }),
    arrivalDue: tracked && checkpoint === 'HANDOVER' && handoverKm == null && !a.marked,
  };
}

/** This session's filed checks, with one more: a HANDOVER keeps its reading, a RETURN is just done. */
function withCheckFiled(prev: { handoverKm?: number; returned?: boolean }, point: Checkpoint, odometer: number) {
  return point === 'HANDOVER' ? { ...prev, handoverKm: odometer } : { ...prev, returned: true };
}

/** The held action a "stays with customer" declaration may release — only a RETURN check can be waived. */
function heldReturnAction(pending: { checkpoint: Checkpoint; action: GuardedAction } | null): GuardedAction | null {
  return pending?.checkpoint === 'RETURN' ? pending.action : null;
}

export function useReplacementChecks(a: UseReplacementChecksArgs) {
  // Checks filed in this session override what the (possibly cached) card said.
  const [captured, setCaptured] = useState<{ handoverKm?: number; returned?: boolean }>({});
  const [pending, setPending] = useState<{ checkpoint: Checkpoint; action: GuardedAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileOnce = useMarkedFiling('replacement-check');
  // "Replacement stays with customer" chosen in this session (or already on the card).
  const [declaredStaysOut, setDeclaredStaysOut] = useState(false);
  const { handoverKm, replacementStaysOut, checkpoint, due, arrivalDue } = checksNow(a, captured, declaredStaysOut);

  const keep = (point: Checkpoint, odometer: number) => setCaptured((prev) => withCheckFiled(prev, point, odometer));

  /** The marking already holds the reading: file it and go on. If it is refused, ask after all, with the reason. */
  async function fileMarked(marked: MarkedReading, action: GuardedAction) {
    const outcome = await fileOnce(marked, (reading) => submitReplacementReadingOrQueue(a.assignmentId, checkpoint, reading));
    if (outcome.status === 'busy') return;
    if (outcome.status === 'refused') {
      setError(outcome.message);
      setPending({ checkpoint, action });
      return;
    }
    keep(checkpoint, marked.odometer);
    action({ replacementStaysOut });
  }

  const guard = (action: GuardedAction) => () => {
    if (!due) return action({ replacementStaysOut });
    if (a.marked) return void fileMarked(a.marked, action);
    setError('');
    setPending({ checkpoint, action });
  };
  // Delivered = the replacement changes hands. Ask for its HANDOVER check
  // there unless this visit's Start already read the replacement (the CCR
  // drove it out) — Completed Job still files the handover later (option A).
  const guardDelivery = (action: GuardedAction) => () => {
    if (checkpoint !== 'HANDOVER' || a.card.replacementReadAtStartThisVisit) return action({ replacementStaysOut });
    return guard(action)();
  };
  // On a swap the CCR reads the replacement on arrival, still sitting in it,
  // before the keys change hands (field feedback 2026-10-26). Filing it here
  // clears Delivered and Completed Job; closing the sheet unfiled leaves
  // Completed Job asking as before.
  const openArrivalCheck = () => {
    if (!arrivalDue) return;
    setError('');
    setPending({ checkpoint: 'HANDOVER', action: () => {} });
  };

  /** The CCR brought back only the customer's vehicle: no RETURN reading on
   *  this visit. Runs the held action (if any) straight away. */
  const declareReplacementStaysOut = () => {
    setDeclaredStaysOut(true);
    setError('');
    const held = heldReturnAction(pending);
    if (!held) return;
    setPending(null);
    held({ replacementStaysOut: true });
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
      keep(pending.checkpoint, check.reading.odometer);
      setPending(null);
      pending.action({ replacementStaysOut });
    } catch (err) {
      setError(saveErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const service: ServiceRecord = {
    last: a.card.replacementLastServicingMileage ?? null,
    lastDate: a.card.replacementLastServicingDate ?? null,
    next: a.card.replacementNextServicingMileage ?? null,
  };
  const activeCheckpoint = pending?.checkpoint ?? checkpoint;
  const sheet = {
    ...checkSheetText(activeCheckpoint, handoverKm, service),
    isOpen: pending != null && !a.sheetHidden,
    onClose: () => setPending(null),
    vehicleNumber: a.replacementVehicle,
    energy: energyFor(a.replacementFuelType),
    busyLabel: 'Saving…',
    busy,
    serverError: error,
    onSubmit: (check: DashboardCheck) => void submit(check),
    // Only the RETURN check can be waived — a handover always needs its reading.
    onSkipReturn: activeCheckpoint === 'RETURN' ? declareReplacementStaysOut : undefined,
    // Back-To-Back: also a RETURN-only way out (A stays; the customer's other car B comes back).
    backToBack: activeCheckpoint === 'RETURN' ? a.backToBack ?? undefined : undefined,
  };

  return {
    guard,
    guardDelivery,
    arrival: { due: arrivalDue, open: openArrivalCheck },
    sheet,
    tracked: isReplacementTracked(a),
    replacementStaysOut,
    declareReplacementStaysOut,
    /** Drop the held action without running it — a Back-To-Back confirm already stamped the Return. */
    abandonHeld: () => setPending(null),
  };
}
