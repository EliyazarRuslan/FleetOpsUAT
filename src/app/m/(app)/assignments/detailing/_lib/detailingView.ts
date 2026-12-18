import type { FormRules } from '@/lib/formRules/catalog';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { FieldErrors, FormState } from '../_components/types';
import type { JobFlags, VisitFlags } from './detailingFormFlags';
import { START_WAITS_FOR_DEPART_REASON, deriveNextAction, type DepartInput, type NextActionPlan } from './nextAction';
import { earlyJobLock, effectiveClaims, type ClaimEligibilityState } from './claimEligibility';
import type { EarlyJobDepart } from './useEarlyJobDepart';
import { deriveDetailingSections, requiredGaps, requiredHint, type DetailingSectionId, type SectionView } from './sectionStatus';
import { submitLockedByOutstandingPairs } from './submitFooterMode';
import type { SignGates } from './useSignGates';
import type { VehicleOutcomeState } from './vehicleOutcome';
import { deriveVisitIdentity, type VisitIdentity } from './visitIdentity';
import type { PickedChecklist } from './pickedChecklist';

/**
 * Everything the detailing page SHOWS, derived in one place from the state
 * it holds: header identity, section open/status/summary, the next action
 * plan and the required-field hint. Pure — no data flow lives here.
 */

export interface DetailingViewInput {
  form: FormState;
  fieldErrors: FieldErrors;
  rules: FormRules | undefined;
  jobStatus: string | null;
  isCompleted: boolean;
  reopenStatus: string | null;
  isReadyReturn: boolean;
  anyPairOutstanding: boolean;
  hasAssignedScope: boolean;
  submitError: string;
  workshopPairs: MobileWorkshopPair[];
  visit: Pick<VisitFlags, 'currentVisitPair' | 'currentVisitSaved' | 'openRentalVisit' | 'openCloseVisit' | 'closeRentalVisit'>;
  job: Pick<
    JobFlags,
    'notStarted' | 'isRecoveryVisit' | 'fieldsLocked' | 'photosLocked' | 'scopeLocked' | 'showReturn' | 'startBlockedReason' | 'manualStart'
  >;
  milestones: {
    visitStarted: boolean | null;
    visitCollected: boolean | null;
    visitReturned: boolean | null;
    visitDelivered: boolean | null;
  };
  attendedBy: string | null;
  meFullName: string | null | undefined;
  scopeCompleted: boolean;
  scopeSubmitted: boolean;
  reviewMode: boolean;
  mileageRequired: boolean;
  currentKm: number | null;
  expenseErrors: readonly (string | null)[];
  outcome: VehicleOutcomeState;
  photos: readonly PickedPhoto[];
  checklistPicks: PickedChecklist;
  /** Early Job Depart (useEarlyJobDepart); absent = no Depart lane. */
  early?: Pick<EarlyJobDepart, 'view' | 'departOpen' | 'blocksStart' | 'holdsStart' | 'manualStart'>;
  /** Claim eligibility — an Early Job lock shows the $25 in the claim summary. */
  claimEligibility?: ClaimEligibilityState;
  /** Voucher sign gates (useSignGates); absent / gates undefined = no gating. */
  signGates?: Pick<SignGates, 'gates' | 'stageUnmarked'>;
  /** Rental agreement gate on Delivered (useAgreementGate); absent = no gate. */
  agreement?: { toSign: boolean; pending: 'sign' | 'unable' | null };
}

/** The Depart action's inputs while it can still be tapped on an unstarted visit. */
export function departInput(early: DetailingViewInput['early']): DepartInput | null {
  const v = early?.view;
  if (!early || !v) return null;
  return { available: !v.departedAt, leads: early.holdsStart, open: early.departOpen, opensAt: v.opensAt };
}

export interface DetailingView {
  formTitle: string;
  identity: VisitIdentity;
  sections: Record<DetailingSectionId, SectionView>;
  plan: NextActionPlan;
  requiredHint: string | null;
  /** Start needs a reading and the caller can act on it (not review). */
  readingNeeded: boolean;
}

function planFor(i: DetailingViewInput): NextActionPlan {
  const m = i.milestones;
  return deriveNextAction({
    isCompleted: i.isCompleted,
    reopenStatus: i.reopenStatus,
    scopeLocked: i.job.scopeLocked,
    notStarted: i.job.notStarted,
    submitError: i.submitError,
    // A live Depart in flight holds Start (uat: Start never overtakes Depart).
    startBlockedReason: i.early?.blocksStart ? START_WAITS_FOR_DEPART_REASON : i.job.startBlockedReason,
    // A required reading means Start is a tap (it opens the sheet), never an
    // auto-fire; an undeparted Early Job keeps Start manual for this page load.
    manualStart: i.job.manualStart || i.mileageRequired || Boolean(i.early?.manualStart),
    depart: i.job.notStarted ? departInput(i.early) : null,
    isReadyReturn: i.isReadyReturn,
    openRental: i.visit.openRentalVisit,
    closeRental: i.visit.closeRentalVisit,
    // Recovery: Submit completes the job — do not wait for Ready To Return.
    submitLocked: submitLockedByOutstandingPairs(i.anyPairOutstanding, i.job.isRecoveryVisit),
    showCollected: m.visitCollected != null,
    collected: m.visitCollected === true,
    showDelivered: m.visitDelivered != null,
    delivered: m.visitDelivered === true,
    showReturn: i.job.showReturn,
    returned: m.visitReturned === true,
    showScopeCompleted: i.hasAssignedScope,
    scopeCompleted: i.scopeCompleted,
    openClose: i.visit.openCloseVisit,
    readingRequired: i.mileageRequired,
    submitToWorkshop: i.outcome.parkedAtWorkshop,
    signGates: i.signGates?.gates,
    agreementToSign: i.agreement?.toSign ?? false,
    agreementPending: i.agreement?.pending ?? null,
  });
}

function identityFor(i: DetailingViewInput): VisitIdentity {
  return deriveVisitIdentity({
    form: i.form,
    jobStatus: i.jobStatus,
    workshopPairs: i.workshopPairs,
    currentVisitPair: i.visit.currentVisitPair,
    leg: {
      recovery: i.job.isRecoveryVisit,
      openRental: i.visit.openRentalVisit,
      openClose: i.visit.openCloseVisit,
      closeRental: i.visit.closeRentalVisit,
      readyReturn: i.isReadyReturn,
    },
    milestones: i.milestones,
    attendedBy: i.attendedBy,
    meFullName: i.meFullName,
    notStarted: i.job.notStarted,
    visitDone: i.scopeCompleted || i.scopeSubmitted,
    earlyJob: i.early?.view?.state ?? null,
  });
}

export function deriveDetailingView(i: DetailingViewInput): DetailingView {
  const readingNeeded = i.mileageRequired && !i.reviewMode;
  const onPhone = i.photos.length + Object.values(i.checklistPicks).reduce((n, picks) => n + picks.length, 0);
  // An Early Job lock files exactly the $25 — the claim summary says so.
  const e = i.claimEligibility;
  const sectionInput = {
    form: e && earlyJobLock(e) ? effectiveClaims(i.form, e) : i.form,
    fieldErrors: i.fieldErrors,
    rules: i.rules,
    actionTakenShown: i.job.isRecoveryVisit,
    fieldsLocked: i.job.fieldsLocked,
    photosLocked: i.job.photosLocked,
    readingNeeded,
    stageUnmarked: i.signGates?.stageUnmarked ?? false,
    currentKm: i.currentKm,
    expenseErrors: i.expenseErrors,
    outcome: { show: i.outcome.show, value: i.outcome.value, errors: i.outcome.errors },
    workshopPairs: i.workshopPairs,
    photos: { saved: i.visit.currentVisitSaved.length, onPhone },
  };
  return {
    // Recovery/Breakdown jobs (CRSR refs, planner BREAKDOWN slot) share this
    // form but present as the Recovery Form. A later-added scope's visit
    // presents as a plain Detailing Form instead.
    formTitle: i.job.isRecoveryVisit ? 'Recovery Form' : 'Detailing Form',
    identity: identityFor(i),
    sections: deriveDetailingSections(sectionInput),
    plan: planFor(i),
    requiredHint: requiredHint(requiredGaps(sectionInput)),
    readingNeeded,
  };
}
