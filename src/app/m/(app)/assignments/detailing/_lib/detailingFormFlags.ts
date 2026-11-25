import type { MobileWorkshopPair } from '@/lib/mobile/types';
import {
  isCloseRentalScopePair,
  isOpenCloseRentalScopePair,
  isOpenRentalScopePair,
} from '@/lib/openRental';
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { JOB_TYPE_OPTIONS } from '../_components/constants';
import type { VisitPhotoGroup } from '../_components/PhotosSection';
import type { FormState } from '../_components/types';

/** Pure derivations for the detailing form page — every value here is a
 *  function of state the page already holds, recomputed each render exactly
 *  as the inline consts were. No hooks, so they are unit-testable. */

// ── Per-visit photos + leg type ──────────────────────────────────────────────

export interface VisitFlags {
  /** Index of the current visit — first outstanding pair assigned to me. */
  currentVisitIdx: number;
  currentVisitPair: MobileWorkshopPair | null;
  /** Saved photos of the current visit (whole-job photos for legacy jobs). */
  currentVisitSaved: string[];
  /** Every other pair with photos, read-only (so -02 sees what -01 captured). */
  previousVisitGroups: VisitPhotoGroup[];
  /** Open-Close Rental — one trip that delivers the open-rental vehicle AND
   *  collects the close-rental one back. */
  openCloseVisit: boolean;
  /** Open Rental delivery leg (also true for Open-Close, which shares every
   *  rule: auto-start on open, Delivered is the forward action). */
  openRentalVisit: boolean;
  /** Close Rental collection leg — Collected is the only action. */
  closeRentalVisit: boolean;
}

export function deriveVisitFlags(
  workshopPairs: MobileWorkshopPair[],
  savedPhotoUrls: string[],
): VisitFlags {
  const currentVisitIdx = workshopPairs.findIndex(
    (p) => p.mine && !p.completed && !p.unsuccessful,
  );
  const currentVisitPair = currentVisitIdx >= 0 ? workshopPairs[currentVisitIdx] : null;
  const currentVisitSaved =
    currentVisitIdx >= 0 ? workshopPairs[currentVisitIdx].photos : savedPhotoUrls;
  const previousVisitGroups = workshopPairs.flatMap((p, i) =>
    i !== currentVisitIdx && p.photos.length > 0
      ? [{
          label: [p.workshop, p.scope].filter(Boolean).join(' · ') || 'Earlier visit',
          ccr: p.ccr,
          photos: p.photos,
        }]
      : [],
  );
  // Open-Close is tested FIRST: its text also satisfies the single-leg checks
  // below (see isOpenCloseRentalScopePair).
  const openCloseVisit =
    currentVisitIdx >= 0 && isOpenCloseRentalScopePair(workshopPairs[currentVisitIdx]);
  const openRentalVisit =
    openCloseVisit ||
    (currentVisitIdx >= 0 && isOpenRentalScopePair(workshopPairs[currentVisitIdx]));
  const closeRentalVisit =
    !openCloseVisit &&
    currentVisitIdx >= 0 &&
    isCloseRentalScopePair(workshopPairs[currentVisitIdx]);
  return {
    currentVisitIdx,
    currentVisitPair,
    currentVisitSaved,
    previousVisitGroups,
    openCloseVisit,
    openRentalVisit,
    closeRentalVisit,
  };
}

// ── Where the customer vehicle is read ───────────────────────────────────────

/**
 * When a visit reads the customer vehicle's mileage and fuel:
 *  - `collection` — the visit that takes the vehicle from the customer: read
 *    at Start, or at Collected when Start read the replacement;
 *  - `return` — the visit that hands it back (the "Returning of Vehicle"
 *    visit the planner adds with Ready To Return): read at the Return press;
 *  - `none` — a movement in between (workshop to workshop, workshop to HQ):
 *    the vehicle is already in our hands, so nothing is asked. On a Ready To
 *    Return job that is every visit other than the return.
 * Field feedback 2026-11-23: the two readings that matter are the ones taken
 * with the customer.
 */
export type CustomerReadingPoint = 'collection' | 'return' | 'none';

type PairForReading = Pick<MobileWorkshopPair, 'seq' | 'scope' | 'workshop' | 'collected' | 'returned' | 'unsuccessful'>;

export function customerReadingPoint(i: {
  isReadyReturn: boolean;
  currentVisitPair: PairForReading | null;
  workshopPairs: readonly PairForReading[];
}): CustomerReadingPoint {
  const pair = i.currentVisitPair;
  // Rental legs keep their own rules: the vehicle going out or coming back is read at Start.
  if (pair && (isOpenCloseRentalScopePair(pair) || isOpenRentalScopePair(pair) || isCloseRentalScopePair(pair))) return 'collection';
  if (pair && isReturnVehicleScope(pair.scope)) return 'return';
  if (i.isReadyReturn) return 'none';
  // In our hands = another visit collected it and none has handed it back since.
  const others = i.workshopPairs.filter((p) => p.seq !== pair?.seq && !p.unsuccessful);
  return others.some((p) => p.collected) && !others.some((p) => p.returned) ? 'none' : 'collection';
}

// ── Lock / start / recovery gates ────────────────────────────────────────────

export interface JobFlagsInput {
  form: Pick<FormState, 'timeSlot' | 'detailNo' | 'replacementVehicle'>;
  workshopPairs: MobileWorkshopPair[];
  currentVisitPair: MobileWorkshopPair | null;
  openRentalVisit: boolean;
  isCompleted: boolean;
  scopeSubmitted: boolean;
  serverLocked: boolean;
  scopeCompleted: boolean;
  isReadyReturn: boolean;
  visitStarted: boolean | null;
  visitReturned: boolean | null;
  attendedBy: string | null;
  pickUpBy: string | null;
  /** Logged-in mobile user's full name (undefined while auth loads). */
  meFullName: string | null | undefined;
  reviewMode: boolean;
  isWeekLead: boolean;
  srtLeadPending: boolean;
  replacementDecision: string | null;
}

export interface JobFlags {
  /** This CCR/SRT is finished here — the form is read-only. */
  jobLockedForMe: boolean;
  /** Start Job is the pending action (per-visit, or job-level for legacy jobs). */
  notStarted: boolean;
  /** Recovery/Breakdown lane job (CRSR ref or planner BREAKDOWN slot). */
  isRecoveryLane: boolean;
  /** Recovery job opened by someone who does not hold it — view only. */
  viewerOnly: boolean;
  /** The current visit is recovery work (Recovery Form, SRT tier, recovery OT). */
  isRecoveryVisit: boolean;
  /** Start blocked until the CCE decides Replacement Yes/No. */
  replDecisionPending: boolean;
  /** Form fields locked (not started / finished / review / viewer). */
  fieldsLocked: boolean;
  /** Recovery lane and the No. 1 SRT lookup has not resolved yet. */
  leadCheckPending: boolean;
  /** Auto-start must not fire for this caller, or on this visit (a movement in between). */
  suppressAutoStart: boolean;
  /** Footer: scope done while the job stays open (no Reopen offered). */
  scopeLocked: boolean;
  /** Footer: Return belongs to the Ready-To-Return leg only, and needs a
   *  visit of the caller's to stamp (null = no outstanding pair). */
  showReturn: boolean;
  /** Footer: Start Job disabled with this reason. */
  startBlockedReason: string | null;
  /** Footer: manual Start for the holder who did not auto-start (No. 1 after
   *  Proceed) and for a movement in between. Viewers must not see Start. */
  manualStart: boolean;
  /** Photos section: picker goes away once finished or in review mode. */
  photosLocked: boolean;
  /** Where this visit reads the customer vehicle — see customerReadingPoint. */
  customerReading: CustomerReadingPoint;
}

export function deriveJobFlags(i: JobFlagsInput): JobFlags {
  // The single lock: this CCR/SRT is finished here, so the form is read-only.
  // Two shapes, both reported by the assignment card — the whole job is
  // COMPLETED, or every workshop visit assigned to THIS CCR is done while the
  // job stays open for the others. Getting back in is a CCE-approved reopen,
  // never a mobile edit. The server enforces the same rule (409) so an
  // offline write queued mid-job can't land after completion.
  //
  // READY_RETURN is carved out of the scope half (not the COMPLETED half):
  // on the collect-back leg the CCR still owes the report, so their earlier
  // visits being done must not take Submit Job away — until they file it.
  // Mirrors the server rule in deriveDetailingLock.
  const jobLockedForMe =
    i.isCompleted ||
    i.scopeSubmitted ||
    i.serverLocked ||
    (i.scopeCompleted && !i.isReadyReturn);

  // Not started = Start Job is the pending action. Per-VISIT when the caller
  // has an outstanding workshop pair (each -01/-02 visit gets its own Start);
  // job-level attendedBy gate for legacy jobs without pairs. A READY_RETURN
  // job is exempt — the CCE flagged it past working state (Submit must stay
  // reachable even when no CCR ever pressed Start on it).
  const notStarted =
    !jobLockedForMe &&
    !i.isReadyReturn &&
    (i.visitStarted != null ? !i.visitStarted : !i.attendedBy);
  // Recovery/Breakdown lane jobs (CRSR refs, planner BREAKDOWN slot) — used
  // by the gates below and the form title.
  const isRecoveryLane =
    i.form.timeSlot === 'BREAKDOWN' || i.form.detailNo.toUpperCase().startsWith('CRSR');
  // Assigned SRT: a pair stamped to them, or planner Pick Up By naming them.
  // Anyone else on a recovery job is a viewer — open must not start the job.
  const meName = (i.meFullName ?? '').trim().toLowerCase();
  const assignedOnCard =
    i.workshopPairs.some((p) => p.mine) ||
    (Boolean(meName) && (i.pickUpBy ?? '').trim().toLowerCase() === meName);
  // Assigned SRT opens from "Your job" without ?review=1. Treat that as
  // holding even if the pair stamp has not landed yet — the start API
  // still 403s a viewer who deep-links without a dispatch.
  const openedToWork = isRecoveryLane && !i.reviewMode && !i.isWeekLead;
  const iHoldThisJob = assignedOnCard || openedToWork;
  const viewerOnly = isRecoveryLane && !iHoldThisJob;
  // The current visit's nature on a recovery job: the ORIGINAL scope (visit
  // seq 1) and the Ready-To-Return leg are recovery work (Recovery Form, SRT
  // tier, recovery OT). A later-added scope (seq > 1) is detailing work and
  // presents as a plain Detailing Form even though the job sits in the
  // BREAKDOWN lane.
  const isRecoveryVisit =
    isRecoveryLane &&
    (i.currentVisitPair == null ||
      (i.currentVisitPair.seq || 1) <= 1 ||
      isReturnVehicleScope(i.currentVisitPair.scope));
  // Start is gated on the CCE's replacement Yes/No decision — the server
  // rejects Start (409) until replacement_decision is NEEDED/NONE. An
  // assigned replacement vehicle IS the decision (the assign flow clears
  // the decision field once a plate is picked). Recovery jobs are exempt —
  // the SRT must move immediately, replacement is decided in parallel.
  const replDecisionPending =
    notStarted &&
    !i.openRentalVisit &&
    !isRecoveryLane &&
    i.replacementDecision !== 'NEEDED' &&
    i.replacementDecision !== 'NONE' &&
    i.form.replacementVehicle.trim() === '';
  // Fields lock until Start Job is pressed (photo attachments stay allowed);
  // a finished job stays read-only throughout. Review mode locks everything.
  const fieldsLocked = jobLockedForMe || notStarted || i.reviewMode || viewerOnly;

  // Recovery-lane start rules:
  //  - No. 1 opens to read / assign — never auto-start (manual Start if they
  //    take the job themselves via Proceed).
  //  - Other SRTs who do not hold the job view only — never start.
  //  - The assigned SRT opening to work it auto-starts.
  const leadCheckPending = isRecoveryLane && i.srtLeadPending;
  // A movement in between asks for no reading, so nothing stands between
  // opening the job and starting it: keep its Start a tap, as on every other
  // detailing visit — opening a job to look at it must not stamp a start.
  const customerReading = customerReadingPoint(i);
  const tapToStart = !isRecoveryLane && customerReading === 'none';
  const suppressAutoStart = i.reviewMode || viewerOnly || (isRecoveryLane && i.isWeekLead) || tapToStart;

  return {
    jobLockedForMe,
    notStarted,
    isRecoveryLane,
    viewerOnly,
    isRecoveryVisit,
    replDecisionPending,
    fieldsLocked,
    leadCheckPending,
    suppressAutoStart,
    scopeLocked: jobLockedForMe && !i.isCompleted,
    showReturn: i.isReadyReturn && i.visitReturned != null,
    startBlockedReason: replDecisionPending
      ? 'Waiting for the CCE to decide Replacement Yes/No'
      : null,
    manualStart:
      !i.reviewMode &&
      !viewerOnly &&
      (leadCheckPending || (isRecoveryLane && i.isWeekLead) || tapToStart),
    photosLocked: jobLockedForMe || i.reviewMode,
    customerReading,
  };
}

// ── Small gates ──────────────────────────────────────────────────────────────

/** This form is served on two routes: /m/assignments/detailing (Jobs tab) and
 *  its /m/recoveries/job alias (Recovery tab). Leaving the page must return
 *  to the tab it was opened from. */
export function detailingHomePath(pathname: string): '/m/recoveries' | '/m/assignments' {
  return pathname.startsWith('/m/recoveries') ? '/m/recoveries' : '/m/assignments';
}

/**
 * What the visit Start reads: nothing, the customer's vehicle, the CCR's choice
 * (a tracked replacement too), or — on the recovery lane — only the replacement
 * the SRT drives out (they move before reaching the broken-down car; that car is
 * read at Collected, like a detailing job).
 */
export type StartReading = 'none' | 'customer' | 'choose' | 'replacement';

export interface MileageModes {
  /** A visit Start needs an odometer reading on the visit that collects the
   *  vehicle — not on a movement in between (customerReadingPoint). */
  mileageRequired: boolean;
  startReading: StartReading;
}

export function deriveMileageModes(i: {
  notStarted: boolean;
  isRecoveryLane: boolean;
  replacementTracked: boolean;
  customerReading: CustomerReadingPoint;
}): MileageModes {
  const startReading = startReadingOf(i);
  return { mileageRequired: startReading !== 'none', startReading };
}

function startReadingOf(i: Parameters<typeof deriveMileageModes>[0]): StartReading {
  if (!i.notStarted || i.customerReading === 'none') return 'none';
  if (i.isRecoveryLane) return i.replacementTracked ? 'replacement' : 'none';
  return i.replacementTracked ? 'choose' : 'customer';
}

/** Another job-type row may be added once every row is filled and there are
 *  still unchosen options. */
export function canAddJobTypeRow(purposeOfDetail: string[]): boolean {
  return (
    purposeOfDetail.length < JOB_TYPE_OPTIONS.length &&
    purposeOfDetail.every((v) => v !== '')
  );
}

/** Recovery OT auto-trigger: a recovery job still open past the 17:30 shift
 *  end starts overtime at 17:30 automatically — true when the block is still
 *  untouched and should be opened now. `nowClock` is read lazily so the
 *  formatter only runs once the cheaper gates pass. */
export function recoveryOtAutoStartDue(
  form: Pick<FormState, 'overtimeStart' | 'overtimeEnd'>,
  isRecoveryVisit: boolean,
  jobLockedForMe: boolean,
  nowClock: () => string,
): boolean {
  const recoveryOtDue = isRecoveryVisit && !jobLockedForMe && nowClock() > '17:30';
  return recoveryOtDue && form.overtimeStart === '' && form.overtimeEnd === '';
}
