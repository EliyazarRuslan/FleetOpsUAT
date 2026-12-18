'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Spinner from '@/components/ui/spinner';
import { rejectedPhotoMessage, type PickedPhoto, type RejectedPhoto } from '@/lib/mobile/photoUpload';
import { setFlash } from '@/lib/mobile/flash';
import { uploadDetailingPhotos, uploadDetailingPhotosDetailed } from './_lib/uploadDetailingPhotos';
import { startPayload, uploadStartCheckPhoto } from './_lib/startCheck';
import { startSheetVehicleProps } from './_lib/startSheet';
import StartVehiclePicker from './_components/start/StartVehiclePicker';
import { expensesForForm, hydrateDraft } from './_lib/draftHydration';
import { formFromCard } from './_lib/formFromCard';
import { EMPTY_CHECKLIST } from '@/lib/detailingChecklist';
import { useLiveAgreement } from './_lib/useLiveAgreement';
import { cacheVisitStart, loadDetailingCard, markJobCardsChanged } from './_lib/loadDetailingCard';
import { prefetchSigning } from './_lib/prefetchSigning';
import { useAgreementGate } from './_lib/useAgreementGate';
import { EMPTY_FORM, nowSgClock } from './_lib/formDefaults';
import { deriveJobFlags, deriveMileageModes, deriveVisitFlags, detailingHomePath, recoveryOtAutoStartDue } from './_lib/detailingFormFlags';
import { checklistWithoutUrl, pairsWithoutUrl, withoutUrl } from './_lib/removeSavedPhoto';
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { startJobOrQueue } from '@/lib/offline/jobStart';
import DashboardCheckSheet, { type DashboardCheck } from './_components/mileage/DashboardCheckSheet';
import { pickReplacementCard, useReplacementChecks, type GuardedAction, type GuardedActionOptions, type ReplacementCardFields } from './_lib/useReplacementChecks';
import { useCustomerCheck } from './_lib/useCustomerCheck';
import { useStartVehicle } from './_lib/useStartVehicle';
import { useFormRules } from '@/lib/mobile/useFormRules';
import { findFieldSpec, isRequired, missingRequired } from '@/lib/formRules/catalog';
import { scopeActionTaken } from '@/lib/mobile/actionTakenRule';
import type { ReadingRole } from '@/lib/vehicleReadings';
import { useStartMileage } from './_lib/useStartMileage';
import { useMileageRejection } from './_lib/useMileageRejection';
import { claimPayload, useClaimEligibility } from './_lib/claimEligibility';
import { DETAIL_REASON_MESSAGE, detailReasonMissing } from './_lib/claimValidation';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { OVERTIME_PAIR_MESSAGE, overtimePairIncomplete } from '@/lib/overtime';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { deriveTripAllowance } from './_components/tripAllowance';
import type { FormState } from './_components/types';
import { AmendClaimPrompt } from './_components/AmendClaimSheet';
import { useAmendClaim } from './_lib/useAmendClaim';
import { deriveVehicleOutcome, pickedOutcomeOf } from './_lib/vehicleOutcome';
import { useWorkshopList } from '@/lib/mobile/useWorkshopList';
import { useTowVendorNames } from '@/lib/mobile/useTowVendorNames';
import { useExpenseRows } from './_lib/useExpenseRows';
import { useChecklistPhotos } from './_lib/useChecklistPhotos';
import { useJobTypeRows } from './_lib/useJobTypeRows';
import { replacementStaysOutBody, useVisitMilestones } from './_lib/useVisitMilestones';
import { nextVisitState, patchCurrentPair } from './_lib/visitPairs';
import { buildReportPayload, buildSavePayload } from './_lib/reportPayload';
import { captureContext, countPhotos, detailingReceiptBase, uploadEvidence, type UploadTally } from './_lib/detailingReceipt';
import { sendDetailingReport } from './_lib/sendDetailingReport';
import { deriveDetailingView } from './_lib/detailingView';
import VisitActionArea from './_components/DetailingActionBar';
import StartAccidentButton from '@/components/mobile/StartAccidentButton';
import DetailingFormBody from './_components/DetailingFormBody';
import { JobConditionBlocks } from './_components/condition/JobConditionBlock';
import { useMarkedReadings } from './_components/condition/useMarkedReadings';
import { useConditionPeekLine } from './_components/condition/useConditionPeekLine';
import { DepartResult, DepartStatus } from './_components/EarlyJobBar';
import ReplacementArrivalCheck from './_components/mileage/ReplacementArrivalCheck';
import { useVisitDepart } from './_lib/useEarlyJobDepart';
import { useSignGates } from './_lib/useSignGates';
import { gateActionOf } from './_lib/nextAction';
import type { GateAction } from '@/lib/jobMarking/signGates';
import { SIGNATURES_MISSING_CODE } from '@/lib/offline/conflict409';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { useOnline } from '@/lib/mobile/useOnline';
import { applyBackToBackConfirmed, useBackToBack } from './_lib/useBackToBack';
import BackToBackSheet from './_components/backToBack/BackToBackSheet';
import BackToBackDoneNotice from './_components/backToBack/BackToBackDoneNotice';
import type { BackToBackConfirmed } from './_components/backToBack/backToBackApi';

// ── Page component ────────────────────────────────────────────────────────────

// react-doctor-disable-next-line react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-high-complexity-react-function -- every form section is already extracted to ./_components; the remaining bulk is the offline-idempotency / draft-save / photo-upload handlers (prefill, start, reopen, save, submit) and the job-type callbacks, which must stay in the parent that owns the form state; the useState pile mirrors the offline draft-save serialization shape
export default function DetailingFormPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Record id lives in the query string (?id=) so both routes below are static
  // pages the service worker precaches — see src/lib/mobile/routes.ts.
  const assignmentId = searchParams.get('id') ?? '';
  // Leaving the page returns to the tab it was opened from — see detailingHomePath.
  const homePath = detailingHomePath(pathname);
  const { user: mobileUser, logout } = useMobileAuth();
  const queryClient = useQueryClient();

  // Week-lead ("No. 1 SRT") check — the lead opening a recovery-lane job is
  // reading it, not working it, so the auto-start below is suppressed.
  const srtLeadQuery = useQuery<{ isMe: boolean }, Error>({
    queryKey: ['mobile-srt-lead'],
    queryFn: ({ signal }) => mobileApi.get<{ isMe: boolean }>('/api/mobile/srt-lead', signal),
    staleTime: 5 * 60 * 1000,
  });
  const isWeekLead = srtLeadQuery.data?.isMe === true;
  const srtLeadPending = srtLeadQuery.isPending;

  // Review mode (?review=1) — the No. 1 SRT opened the job from "Review job"
  // to read it before deciding: every section is read-only and the action
  // bar offers no Save/Start (the tappable contact number is the one action).
  // Read once on mount so a later in-place URL change cannot flip the form
  // between read-only and editable mid-session.
  const [reviewMode] = useState<boolean>(() => searchParams.get('review') === '1');

  // Stable client report id for idempotent retry — persisted per assignment
  // so a remount (e.g. Android killing the tab after a queued offline
  // submit) reuses the same id instead of minting a new one, which would let
  // a second submit enqueue a second item. Cleared once the report is
  // actually SENT — see handleSubmit's success path.
  const clientReportId = useStableClientId(`detailing:${assignmentId}`);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [prefillLoading, setPrefillLoading] = useState(true);
  const [prefillError, setPrefillError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  // Set when a Save or Submit was stored offline (queued) rather than sent.
  const [offlineFlash, setOfflineFlash] = useState(false);
  const [savedPhotoUrls, setSavedPhotoUrls] = useState<string[]>([]);
  const [attendedBy, setAttendedBy] = useState<string | null>(null);
  const [pickUpBy, setPickUpBy] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  // Completed jobs render read-only — no check-in gate, no Save/Submit.
  const [isCompleted, setIsCompleted] = useState(false);
  // Raw planner status — the filed Recovery Form mirrors its Vehicle Outcome from it.
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  // CCE flagged Ready To Return — Submit Job unlocks, Save/Completed lock.
  const [isReadyReturn, setIsReadyReturn] = useState(false);
  // ANY workshop pair (any CCR's) still open — Submit Job stays locked.
  const [anyPairOutstanding, setAnyPairOutstanding] = useState(false);
  const [reopenStatus, setReopenStatus] = useState<string | null>(null);

  // Planner Workshop & Job Scope pairs — read-only mirror of the web rows;
  // when present they replace the legacy job-type selector.
  const [workshopPairs, setWorkshopPairs] = useState<MobileWorkshopPair[]>([]);
  // Planner replacement decision — 'NONE' hides the replacement fields.
  const [replacementDecision, setReplacementDecision] = useState<string | null>(null);
  // Early Job $25 view from the cached card — the claim query refreshes it.
  const [cardEarlyJob, setCardEarlyJob] = useState<EarlyJobView | null>(null);
  // The loaded card — the Vehicle condition block reads the job off it.
  const [jobCard, setJobCard] = useState<DetailingCard | null>(null);
  // Per-visit Start state — null when the caller has no outstanding pair
  // (legacy jobs fall back to the job-level attendedBy gate).
  const [visitStarted, setVisitStarted] = useState<boolean | null>(null);
  // Odometer for the Start gate — see useStartMileage.
  const loadedRules = useFormRules();
  const mileage = useStartMileage();
  const { hydrate: hydrateMileage } = mileage;
  // Replacement fields from the job card — feeds useReplacementChecks. Set in
  // the same prefill batch as `prefillLoading` — the once-per-load auto-start
  // effect reads `replacementTracked` from that render, so keep it batched.
  const [replacementCard, setReplacementCard] = useState<ReplacementCardFields>({});
  // Per-visit milestones — CCR collected / handed back / delivered the vehicle.
  const [visitCollected, setVisitCollected] = useState<boolean | null>(null);
  const [visitReturned, setVisitReturned] = useState<boolean | null>(null);
  const [visitDelivered, setVisitDelivered] = useState<boolean | null>(null);

  // "Completed Job" — per-CCR scope completion (job stays open for others).
  const [hasAssignedScope, setHasAssignedScope] = useState(false);
  // Scope pair seq this visit was dispatched for — sent as visitSeq so the
  // report is pinned to its visit (amendment chain groups on it).
  const assignedPairSeqRef = useRef<number | null>(null);
  // This CCR's effective filed report for a completed visit (completed tab
  // only) — drives the "Amend claim" affordance and the sheet's defaults.
  const [effectiveReport, setEffectiveReport] = useState<DetailingCard['effectiveReport']>(null);
  const [scopeCompleting, setScopeCompleting] = useState(false);
  const [scopeCompleted, setScopeCompleted] = useState(false);
  // Submit landed as a scope-only completion (job stays open for other CCRs).
  const [scopeSubmitted, setScopeSubmitted] = useState(false);
  // The server refused a write because this job is finished for us (409).
  // Covers what the card can't tell us — e.g. reopening a job whose report we
  // already filed on an earlier visit to the page.
  const [serverLocked, setServerLocked] = useState(false);

  const target = { vehicleNumber: form.vehicleNumber, assignmentId };
  const expenses = useExpenseRows(form.expenses, setForm, target);
  const checklist = useChecklistPhotos(target);
  const jobTypes = useJobTypeRows(form.purposeOfDetail, setForm);

  // ── Per-visit photos + leg type ───────────────────────────────────────────
  // Current visit = first outstanding pair assigned to me; earlier pairs
  // render read-only; Open/Close Rental legs change the action set. See
  // deriveVisitFlags for the rules.
  const visitFlags = deriveVisitFlags(workshopPairs, savedPhotoUrls);
  // Under the closed Vehicle header: where vehicle condition stands (job marking; null when off or not on the job).
  const conditionPeek = useConditionPeekLine(jobCard && { ...jobCard, workshopPairs });
  const { currentVisitPair, currentVisitSaved, previousVisitGroups, openCloseVisit, openRentalVisit, closeRentalVisit } = visitFlags;
  // Which vehicle the Start reads + what each visit already had read — see useStartVehicle.
  const startVehicle = useStartVehicle(currentVisitPair?.seq);
  const { hydrate: hydrateStartVehicle } = startVehicle;

  // ── Lock / start / recovery gates ─────────────────────────────────────────
  // Read-only lock, Start gate, recovery-lane holder/viewer rules and the
  // replacement-decision Start block — see deriveJobFlags for the rules
  // (mirrors the server's deriveDetailingLock).
  const jobFlags = deriveJobFlags({
    form,
    workshopPairs,
    currentVisitPair,
    openRentalVisit,
    isCompleted,
    scopeSubmitted,
    serverLocked,
    scopeCompleted,
    isReadyReturn,
    visitStarted,
    visitReturned,
    attendedBy,
    pickUpBy,
    meFullName: mobileUser?.fullName,
    reviewMode,
    isWeekLead,
    srtLeadPending,
    replacementDecision,
  });
  const {
    jobLockedForMe,
    notStarted,
    isRecoveryLane,
    isRecoveryVisit,
    replDecisionPending,
    fieldsLocked,
    leadCheckPending,
    suppressAutoStart,
    photosLocked,
    customerReading,
  } = jobFlags;
  // Action Taken is recovery work only: a detailing visit is never held to it.
  const formRules = scopeActionTaken(loadedRules, isRecoveryVisit);

  // Passive location sharing while the job is actively being worked
  // (loaded, not finished, and Start pressed → attendedBy set).
  const { active: locationActive, denied: locationDenied } = useLocationStream({
    enabled: !prefillLoading && !jobLockedForMe && Boolean(attendedBy),
    vehicle: form.vehicleNumber || null,
    jobId: assignmentId,
  });

  /** Mirror the next outstanding visit (or scope done) after the current one closed. */
  function applyNextVisit(updated: MobileWorkshopPair[]) {
    const next = nextVisitState(updated);
    setVisitStarted(next.visitStarted);
    setVisitCollected(next.visitCollected);
    setVisitReturned(next.visitReturned);
    setVisitDelivered(next.visitDelivered);
    setScopeCompleted(next.scopeCompleted);
  }

  // ── Prefill from assignments ───────────────────────────────────────────────

  const { resetRows: resetExpenseRows } = expenses;
  const { setSavedChecklist } = checklist;
  /** Card → local state, in the one prefill batch (see replacementCard). */
  const applyCard = useCallback((card: DetailingCard) => {
    setJobCard(card);
    setIsCompleted(card.status === 'COMPLETED');
    setIsReadyReturn(card.status === 'READY_RETURN');
    setJobStatus(card.status ?? null);
    setAnyPairOutstanding(card.anyPairOutstanding ?? false);
    setReopenStatus(card.reopenStatus ?? null);
    const draft = hydrateDraft(card.draft);
    // A filed visit's draft no longer carries its expenses — show the filed ones.
    const draftPatch = { ...draft, expenses: expensesForForm(draft.expenses, card.effectiveReport?.expenses) };
    setForm((prev) => ({ ...prev, ...formFromCard(card, draftPatch) }));
    // Trip allowance is derived (claims replace the per-detail default) —
    // recompute from the restored claims so a stale drafted value never wins.
    setForm((prev) => ({ ...prev, totalTripAllowance: deriveTripAllowance(prev) }));
    // Parallel per-row receipt picker state must match the restored rows.
    resetExpenseRows((draftPatch.expenses ?? []).length);
    setSavedPhotoUrls(card.photoUrls ?? []);
    setSavedChecklist(card.checklistPhotos ?? { ...EMPTY_CHECKLIST });
    setAttendedBy(card.attendedBy ?? null);
    setPickUpBy(card.pickUpBy ?? null);
    setHasAssignedScope(card.assignedPairSeq != null);
    assignedPairSeqRef.current = card.assignedPairSeq ?? null;
    setEffectiveReport(card.effectiveReport);
    setScopeCompleted(card.assignedScopeCompleted ?? false);
    setWorkshopPairs(card.workshopPairs ?? []);
    setReplacementDecision(card.replacementDecision ?? null);
    setCardEarlyJob(card.earlyJob ?? null);
    setVisitStarted(card.visitStarted ?? null);
    hydrateMileage(card);
    setReplacementCard(pickReplacementCard(card));
    hydrateStartVehicle(card);
    setVisitCollected(card.visitCollected ?? null);
    setVisitReturned(card.visitReturned ?? null);
    setVisitDelivered(card.visitDelivered ?? null);
  }, [hydrateMileage, hydrateStartVehicle, resetExpenseRows, setSavedChecklist]);

  const prefill = useCallback(async () => {
    if (!assignmentId) {
      setPrefillLoading(false);
      return;
    }
    setPrefillLoading(true);
    setPrefillError('');
    try {
      // Route the lookup through the persisted React Query cache (active
      // list → completed list → recovery-lane job) so the form still opens
      // offline once those queries have been fetched once while online.
      const { card } = await loadDetailingCard(queryClient, assignmentId);
      if (!card) {
        setPrefillError('Assignment not found in queue. You can still fill the form manually.');
        setPrefillLoading(false);
        return;
      }
      applyCard(card);
      // Keep the rental agreement readable offline while it awaits the customer's signature.
      if (card.agreementToSign) void prefetchSigning(assignmentId, queryClient);
    } catch (err) {
      // A 401 means the session is gone, not merely offline — loadDetailingCard
      // rethrows it rather than masking it with a stale cached card. Bounce to
      // login instead of showing an error the runner can't act on.
      if (err instanceof MobileApiError && err.status === 401) {
        logout();
        router.replace('/m/login');
        return;
      }
      setPrefillError(
        err instanceof MobileApiError
          ? err.message
          : 'Could not load assignment. Fill the form manually.',
      );
    } finally {
      setPrefillLoading(false);
    }
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); assignmentId, queryClient, logout, router are the only reactive values (setState/mobileApi/module helpers are stable, queryClient identity is stable per provider, applyCard is a stable useCallback over stable setters/hydrators); intentionally narrow so prefill re-runs only on id change
  }, [assignmentId, queryClient, logout, router, applyCard]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async prefill sets state on completion; pre-existing pattern, flagged after react-hooks plugin bump
    void prefill();
  }, [prefill]);

  // Leaving the form (Open voucher, back, another tab): anything pressed here
  // — Save, Collected, Return — changed the job, so its cached card is old.
  // Marked changed, the next open reads it from the server, not this copy.
  useEffect(() => {
    if (!assignmentId) return undefined;
    return () => markJobCardsChanged(queryClient, assignmentId);
  }, [assignmentId, queryClient]);

  // ── Field helpers ─────────────────────────────────────────────────────────

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      // Total Trip Allowance is DERIVED, never typed: any checked major-job
      // claim replaces the per-detail default outright (business rule
      // 2026-07-30). Recompute whenever an input it depends on changes.
      if (key === 'claim12' || key === 'claim25' || key === 'claim32' || key === 'claim40' || key === 'numberOfDetail') {
        next.totalTripAllowance = deriveTripAllowance(next);
      }
      return next;
    });
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  }

  // This visit's markings prefill the dashboard checks. Each check still needs its own photo.
  const marked = useMarkedReadings({ card: jobCard, workshopPairs, visit: currentVisitPair, atReturn: isReadyReturn });

  // Back-To-Back: a third way out of the replacement RETURN check (scope + table on the card; needs signal).
  const online = useOnline();
  useLiveAgreement(queryClient, !prefillLoading && jobCard?.id === assignmentId ? assignmentId : '', online, setJobCard, setForm);
  const backToBack = useBackToBack({ card: jobCard && { ...jobCard, workshopPairs }, vehicleOutcome: pickedOutcomeOf(form)?.code ?? null, online });

  // Replacement dashboard checks (handover / return) — see useReplacementChecks.
  const {
    guard: guardReplacement,
    guardDelivery: guardReplacementDelivery,
    arrival: replacementArrival,
    sheet: replacementSheet,
    tracked: replacementTracked,
    replacementStaysOut,
    abandonHeld: abandonHeldReplacementAction,
  } = useReplacementChecks({
    assignmentId,
    replacementVehicle: form.replacementVehicle,
    replacementFuelType: form.replacementFuelType,
    replacementDecision,
    rentalLegs: [openRentalVisit, closeRentalVisit, openCloseVisit],
    isReadyReturn,
    replacementStaysOut: Boolean(replacementCard.replacementKeptThisVisit),
    card: { ...replacementCard, replacementReadAtStartThisVisit: startVehicle.replacementReadAtStart },
    marked: marked.replacement,
    backToBack: backToBack.choice,
    sheetHidden: backToBack.isOpen,
    // Back-To-Back B job: A went out on the parent job — no HANDOVER / arrival check here.
    handedOutElsewhere: Boolean(jobCard?.backToBackParentJobId),
  });

  // Customer-vehicle check where the vehicle changes hands with the customer: at
  // Collected on the collecting visit, at Return on the returning one (and the
  // Completed Job / Submit fallback); never in between — see useCustomerCheck.
  const { guard: guardCustomer, guardCollected, sheet: customerSheet } = useCustomerCheck({
    assignmentId,
    vehicleNumber: form.vehicleNumber,
    fuelType: form.fuelType,
    service: mileage.service,
    jobKm: mileage.jobKm,
    visitSeq: startVehicle.visitSeq,
    readThisVisit: startVehicle.customerRead,
    started: !notStarted,
    rentalLegs: [openRentalVisit, closeRentalVisit, openCloseVisit],
    onFiled: mileage.record,
    marked: marked.customer,
    point: customerReading,
  });
  // Return / Completed Job / Submit: whichever vehicle is still unread gets asked, customer first.
  const guardAllReadings = (action: GuardedAction) => guardCustomer(guardReplacement(action));

  // Voucher stages to sign before Collected / Delivered / Return / Submit (off unless marking is on).
  const keptNow = replacementStaysOut || currentVisitPair?.replacementKept === true;
  const signGates = useSignGates({
    card: jobCard && { ...jobCard, workshopPairs },
    ccrName: mobileUser?.fullName ?? '',
    outcome: pickedOutcomeOf(form),
    locked: fieldsLocked,
    active: !fieldsLocked,
    replacement: { kept: keptNow, undecided: replacementTracked && !keptNow && !replacementCard.replacementReturnDone },
    collectsFromCustomer: customerReading === 'collection',
    onRefused: setSubmitError,
  });
  const signed = signGates.guard;
  /** Readings first (a Return check may declare the replacement staying out), then the gate again on what was declared. */
  const signedAfterReadings = (action: GateAction, run: GuardedAction) =>
    signed(action, guardAllReadings((o) => signed(action, () => run(o), o.replacementStaysOut)()));
  // On the Open Rental leg Completed Job is the visit's Submit Job (gated); elsewhere it is not gated.
  const scopeGate = gateActionOf('scope-completed', openRentalVisit);

  // Which $12/$25/$40 tier this visit may claim (server-checked again on submit).
  const claimEligibility = useClaimEligibility({
    assignmentId, loading: prefillLoading, locked: fieldsLocked, reviewMode, unstarted: notStarted, fallbackEarlyJob: cardEarlyJob,
  });
  // Depart (Early Job $25) — never on the recovery lane (SRT) or in review.
  const early = useVisitDepart({
    assignmentId, visitSeq: currentVisitPair?.seq, isRecoveryLane, reviewMode, notStarted, eligibility: claimEligibility,
  });

  /** Detach a saved photo/video from this job (wrong file). Server strips it
   *  from photo_urls / checklist / visit pairs; mirror that locally so the
   *  thumbnail vanishes without a refetch. */
  async function removeSavedPhoto(url: string): Promise<void> {
    await mobileApi.del(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/photos`, { url });
    setSavedPhotoUrls((prev) => withoutUrl(prev, url));
    setSavedChecklist((prev) => checklistWithoutUrl(prev, url));
    setWorkshopPairs((prev) => pairsWithoutUrl(prev, url));
  }

  // Recovery Form: where the customer's vehicle is when the CCR leaves —
  // decides whether Submit completes the job or parks it at Workshop. A
  // replacement out pre-selects "Sent to workshop"; the CCR can override.
  const vehicleOutcome = deriveVehicleOutcome({
    picked: form.vehicleOutcome,
    replacementVehicle: form.replacementVehicle,
    replacementDecision,
    locked: fieldsLocked,
    jobStatus,
    isRecoveryVisit,
    workshopName: form.workshopName,
    pairs: workshopPairs,
    towVendor: form.towVendor,
    outsourceType: form.outsourceType,
  });
  const workshops = useWorkshopList();
  const vendors = useTowVendorNames();

  // ── Validation ────────────────────────────────────────────────────────────

  function validate(overtimeEndOverride?: string): boolean {
    const errors: Partial<Record<keyof FormState, string>> = { ...vehicleOutcome.errors };
    if (!form.vehicleNumber.trim()) errors.vehicleNumber = 'Vehicle number is required.';
    // Admin-configurable required fields (Settings → Required Fields).
    for (const key of missingRequired(formRules, 'mobile-detailing-job', form as unknown as Record<string, unknown>)) {
      const label = findFieldSpec('mobile-detailing-job', key)?.label ?? key;
      errors[key as keyof FormState] = `${label} is required.`;
    }
    // Overtime is optional as a block, but half a pair can't be costed. The
    // recovery auto-trigger may supply the end time at submit (state hasn't
    // flushed yet), so it validates against the effective value.
    const effectiveOtEnd = form.overtimeEnd || overtimeEndOverride || '';
    if (overtimePairIncomplete(form.overtimeStart, effectiveOtEnd)) {
      errors.overtimeStart = OVERTIME_PAIR_MESSAGE;
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  // ── Start ──────────────────────────────────────────────────────────────────

  /** Local mirror of a start — identical for a sent and a queued start. */
  function applyStart(res: { attendedBy: string; detailDate?: string; startTime?: string }) {
    cacheVisitStart(queryClient, assignmentId, res.attendedBy);
    setAttendedBy(res.attendedBy);
    // Per-visit gate: this visit is now started (no-op for legacy jobs).
    setVisitStarted((prev) => (prev == null ? prev : true));
    // Start also starts the job clock — Detail Date + Start Time (SGT);
    // mirror them into the read-only Schedule fields.
    setForm((prev) => ({
      ...prev,
      ...(res.detailDate ? { detailDate: res.detailDate } : {}),
      ...(res.startTime ? { startTime: res.startTime } : {}),
    }));
  }

  /** "Saved on this phone" flash for a queued Start / Save. */
  function flashOffline() {
    setOfflineFlash(true);
    setTimeout(() => setOfflineFlash(false), 4000);
  }

  // Start: check in (tracker events + Pick Up By) AND stamp this CCR/SRT as
  // the job's attender. Viewing a job records nothing — only Start does.
  // Offline (or a dead link) both writes are queued in order and the form
  // proceeds on the local mirror. Detail Date already defaults to today, so
  // only Start Time is stamped here when blank — the server likewise stamps
  // the clock only when blank, so "now" locally matches what the replay will
  // persist on a job that was never clocked.
  async function handleStart(check?: DashboardCheck) {
    const payload = startPayload(check, startVehicle.role);
    if (starting) return;
    setSubmitError('');
    setStarting(true);
    try {
      // Key the queued start by the visit's stable `seq`, not its array
      // index — the CCE can add or reorder pairs between an offline start
      // and a later reload, and a shifted index would queue a second start
      // for the same visit.
      const outcome = await startJobOrQueue(assignmentId, {
        ...(currentVisitPair ? { visitKey: String(currentVisitPair.seq) } : {}),
        ...payload,
      });
      // Sent or queued, the reading is now this visit's — the queued start
      // replays it with the same body. The dashboard photo follows, tagged
      // with the reading id (queued behind the start when offline).
      // Only a customer reading is the job's mileage (the vehicle-section
      // view); a replacement reading carries none, so close the sheet here.
      mileage.record(payload.currentMileage);
      mileage.closeSheet();
      startVehicle.recordStart(check != null);
      uploadStartCheckPhoto(check, startSheetVehicle.vehicleNumber, assignmentId);
      if (outcome.status === 'sent') {
        applyStart(outcome.data);
        return;
      }
      applyStart({
        // `||` not `??` — mirrors the server's `full_name || fullName ||
        // email`, so an account with an empty full name falls through.
        attendedBy: mobileUser?.fullName || mobileUser?.email || 'You',
        ...(form.startTime ? {} : { startTime: nowSgClock() }),
      });
      flashOffline();
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
      );
    } finally {
      setStarting(false);
    }
  }

  // What the visit Start reads — see deriveMileageModes.
  const { mileageRequired, startReading } = deriveMileageModes({ notStarted, isRecoveryLane, replacementTracked, customerReading });
  // An older build's queued typed Current Mileage the server refused (banner + restore).
  const mileageRefusal = useMileageRejection({
    clientReportId,
    ready: !prefillLoading,
    onRestore: (patch) => {
      setForm((prev) => {
        const next = { ...prev, ...patch };
        return { ...next, totalTripAllowance: deriveTripAllowance(next) };
      });
      if (patch.expenses) resetExpenseRows(patch.expenses.length);
    },
  });
  // With a tracked replacement the CCR first picks which vehicle they are with.
  const openStart = () => (startReading === 'none' ? void handleStart() : startVehicle.begin(startReading, mileage.openSheet));
  const startSheetVehicle = startSheetVehicleProps(startVehicle.role, {
    customer: { vehicleNumber: form.vehicleNumber, fuelType: form.fuelType, service: mileage.service, jobKm: mileage.jobKm },
    replacement: { vehicleNumber: form.replacementVehicle, fuelType: form.replacementFuelType, card: replacementCard },
  });

  // The job starts the moment the CCR opens it — no Start Job press. Where a
  // reading is required the Start sheet opens instead (Start fires from it). Fires
  // once per page load; on failure the action bar falls back to a manual Start
  // button (submitError is set by handleStart). Held while the replacement
  // decision blocks Start (the server would 409) — the CCE's Yes/No landing
  // flips replDecisionPending and the effect fires then. Recovery-lane
  // callers: leadCheckPending / suppressAutoStart (deriveJobFlags) hold the
  // auto-start for No. 1 and for viewers who do not hold the job.
  const autoStartAttempted = useRef(false);
  // react-doctor-disable-next-line react-doctor/no-set-state-after-await-in-effect -- handleStart's post-await setState calls are shared with the manual Start button; the once-per-load ref guard plus handleStart's own `starting` guard make the effect fire exactly once, and a post-unmount setState is a React no-op here
  useEffect(() => {
    if (prefillLoading || !notStarted || replDecisionPending || autoStartAttempted.current) return;
    if (leadCheckPending || suppressAutoStart || early.startPending) return;
    autoStartAttempted.current = true;
    // An undeparted scheduled Early Job: the CCR sees Depart first, then Starts by hand.
    if (early.holdsStart) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- handleStart's synchronous `starting` flag is the manual Start button's own guard; this effect is the auto-start trigger (or Start-sheet opener), fired once per load
    openStart();
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- handleStart is stable in behavior (guards on `starting`); the effect must fire exactly once when an unstarted visit finishes prefill
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillLoading, notStarted, replDecisionPending, leadCheckPending, suppressAutoStart, mileageRequired, early.holdsStart, early.startPending]);

  // Selected Additional Major Job Claim, sent with Completed Job / Return so
  // the auto-claim (which only stores the $2 detail allowance) also records
  // the tier on the job statement.
  function majorClaimStamp(): { majorJobClaim?: string; numberOfDetail?: number } {
    const { majorJobClaim } = claimPayload(form, claimEligibility);
    const numberOfDetail = parseInt(form.numberOfDetail, 10) || 1;
    return {
      ...(majorJobClaim ? { majorJobClaim } : {}),
      numberOfDetail,
    };
  }

  /** Back-To-Back confirmed — the server already stamped this visit's Return; see applyBackToBackConfirmed. */
  const onBackToBackConfirmed = (result: BackToBackConfirmed & { plate: string }) =>
    applyBackToBackConfirmed(result, {
      abandonHeld: abandonHeldReplacementAction, confirmed: backToBack.confirmed, setVisitReturned, setWorkshopPairs,
      setReplacementCard, setJobCard, queryClient, assignmentId,
    });

  // Rental agreement gate on Delivered (Open Rental / Open-Close handover) — see useAgreementGate.
  const agreementGate = useAgreementGate(assignmentId, jobCard?.agreementToSign === true);

  // Delivered / Collected / Return / Reopen / Failed Job — see useVisitMilestones.
  const milestones = useVisitMilestones({
    assignmentId,
    homePath,
    replace: (path) => router.replace(path),
    form,
    photos,
    setPhotos,
    workshopPairs,
    setWorkshopPairs,
    visit: { collected: visitCollected, returned: visitReturned, delivered: visitDelivered },
    setVisitCollected,
    setVisitReturned,
    setVisitDelivered,
    setReopenStatus,
    setScopeCompleted,
    setSubmitError,
    applyNextVisit,
    openCloseVisit,
    scopeCompleted,
    majorClaimStamp,
    agreement: { pending: agreementGate.pending, beforeDelivered: agreementGate.beforeDelivered },
  });

  /** Upload the picked visit photos now (detailed — refused ones are parked under Sync). */
  async function uploadVisitPhotos(token: string | null): Promise<{ urls: string[]; rejected: RejectedPhoto[] }> {
    if (photos.length === 0 || !token) return { urls: [], rejected: [] };
    return uploadDetailingPhotosDetailed(photos, token, form.vehicleNumber, assignmentId, 'visit');
  }

  /** Mirror a Completed Job locally: the current visit pair closes; the next
   *  outstanding visit (if any) resets the Start gate + Completed button. */
  function mirrorScopeCompleted(photoUrls: string[]) {
    const { idx, pairs: updated } = patchCurrentPair(workshopPairs, (p) => ({
      completed: true,
      photos: [...new Set([...p.photos, ...photoUrls])],
    }));
    if (idx >= 0) {
      setWorkshopPairs(updated);
      applyNextVisit(updated);
    } else {
      setScopeCompleted(true);
    }
  }

  // "Completed Job" — marks only THIS CCR's workshop scope done. The job
  // stays open (other CCRs may still be working); the planner highlights the
  // completed pair light green. Whole-job completion = Submit Job.
  async function handleScopeCompleted(o?: GuardedActionOptions) {
    if (scopeCompleting || scopeCompleted) return;
    // Action Taken (and any other required field) must be filled before this
    // visit can be marked done. Submit Job already runs validate(); Completed
    // Job did not, so a blank Action Taken still closed the visit.
    if (!validate()) {
      setSubmitError(
        isRequired(formRules, 'mobile-detailing-job', 'actionTaken', true) && !form.actionTaken.trim()
          ? 'Action Taken is required before completing the job.'
          : 'Fill in the required fields before completing the job.',
      );
      return;
    }
    setSubmitError('');
    setScopeCompleting(true);
    try {
      // Upload pending photos first — they attach to the visit being completed.
      const token = getMobileToken();
      const photoUrls = photos.length > 0 && token
        ? await uploadDetailingPhotos(photos, token, form.vehicleNumber, assignmentId, 'visit')
        : [];
      const checklistUploaded = token ? await checklist.uploadChecklistPhotos(token) : {};
      const hasChecklist = Object.keys(checklistUploaded).length > 0;
      await mobileApi.post<{ completedPairs: number }>(
        `/api/mobile/assignments/${assignmentId}/scope-completed`,
        {
          ...(photoUrls.length > 0 ? { photoUrls } : {}),
          ...(hasChecklist ? { checklistPhotos: checklistUploaded } : {}),
          ...replacementStaysOutBody(o),
          actionTaken: form.actionTaken.trim(),
          ...majorClaimStamp(),
        },
      );
      if (photos.length > 0) setPhotos([]);
      checklist.commitChecklistUploads(checklistUploaded);
      mirrorScopeCompleted(photoUrls);
    } catch (err) {
      // Rental stage(s) unsigned (server backstop): say which and link to it, as Submit does.
      if (err instanceof MobileApiError && err.code === SIGNATURES_MISSING_CODE) return signGates.refuseFromServer(err.message);
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to mark your job scope completed. Please try again.',
      );
    } finally {
      setScopeCompleting(false);
    }
  }

  // Mid-job save: jobs that can't be completed today — persist the remarks
  // back to fc_detailing_jobs so the Command Center planner reflects them.
  // Resolves whether the job is saved (a queued save counts) — Open voucher waits on it.
  async function handleSave(): Promise<boolean> {
    if (jobLockedForMe) return true;
    if (saving || submitting) return false;
    setSubmitError('');
    setSaving(true);
    try {
      const token = getMobileToken();
      // Upload pending photos so a mid-job save persists them too. A photo the
      // server permanently refuses (413 too-large, etc.) is already durably
      // parked under Sync by the upload helper — `rejected` is only read here
      // to surface a message; it is never re-held in state.
      const { urls: photoUrls, rejected: rejectedPhotos } = await uploadVisitPhotos(token);
      const checklistUploaded = token ? await checklist.uploadChecklistPhotos(token) : {};
      // Upload per-expense receipt photos and fold their URLs into the rows
      // so the draft (and later restore) carries them.
      const expenseRows = token ? await expenses.uploadExpensePhotos(token) : form.expenses;
      // Send now, or queue when offline / the link is dead. Either way every
      // photo that DID upload is referenced by the (sent or queued) payload, so
      // the local bookkeeping below is identical; only the confirmation differs.
      const saveOutcome = await submitOrQueue({
        id: `${clientReportId}:save`,
        url: `/api/mobile/assignments/${assignmentId}/save`,
        body: buildSavePayload({ form, expenseRows, photoUrls, checklistUploaded }),
        kind: 'detailing-save',
      });
      afterSaveUploads(photoUrls, rejectedPhotos);
      checklist.commitChecklistUploads(checklistUploaded);
      if (saveOutcome.status === 'queued') {
        flashOffline();
        return true;
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
      return true;
    } catch (err) {
      // 409 = the job (or our part of it) finished while the form was open.
      // Lock rather than invite a retry that can never succeed.
      if (err instanceof MobileApiError && err.status === 409) setServerLocked(true);
      setSubmitError(err instanceof MobileApiError ? err.message : 'Save failed. Please try again.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Move uploaded photos into the saved strip (and onto the current visit's
   *  pair — the server attributed them there too), then clear the picks:
   *  they are uploaded, queued for replay, or durably parked under Sync. */
  function afterSaveUploads(photoUrls: string[], rejectedPhotos: RejectedPhoto[]) {
    if (photoUrls.length > 0) {
      setSavedPhotoUrls((prev) => Array.from(new Set([...prev, ...photoUrls])));
      setWorkshopPairs((prev) => {
        const r = patchCurrentPair(prev, (p) => ({ photos: [...new Set([...p.photos, ...photoUrls])] }));
        return r.idx < 0 ? prev : r.pairs;
      });
    }
    if (photos.length > 0) setPhotos([]);
    if (rejectedPhotos.length > 0) setSubmitError(rejectedPhotoMessage(rejectedPhotos));
  }

  // Recovery OT auto-trigger: a recovery job still open past the 17:30 shift
  // end starts overtime at 17:30 automatically — the SRT sees the start time
  // pre-filled; the end time stamps itself at completion (handleSubmit).
  if (recoveryOtAutoStartDue(form, isRecoveryVisit, jobLockedForMe, nowSgClock)) {
    setForm((prev) =>
      prev.overtimeStart === '' && prev.overtimeEnd === ''
        ? { ...prev, overtimeStart: '17:30' }
        : prev,
    );
  }

  /** Submit behind the replacement handover/return check when one is due. */
  const submitPress = () => signedAfterReadings('submit', (o) => void handleSubmit(o.replacementStaysOut))();
  function submitGuarded(e: React.FormEvent) {
    e.preventDefault();
    submitPress();
  }

  /** Recovery OT auto-trigger, closing half: the job completes now, so an
   *  auto-opened (or hand-opened) overtime block without an end time gets the
   *  completion clock. Returns the end time to validate/send with. */
  function closeRecoveryOvertime(): string | undefined {
    if (!(isRecoveryVisit && form.overtimeStart && !form.overtimeEnd)) return undefined;
    const now = nowSgClock();
    if (now <= form.overtimeStart) return undefined;
    setForm((prev) => (prev.overtimeEnd === '' ? { ...prev, overtimeEnd: now } : prev));
    return now;
  }

  /** Client checks before a submit; false = blocked (errors already shown). */
  function submitChecksPass(autoOvertimeEnd: string | undefined): boolean {
    if (!validate(autoOvertimeEnd)) return false;
    if (detailReasonMissing(form)) {
      setSubmitError(DETAIL_REASON_MESSAGE);
      return false;
    }
    if (!expenses.validateExpenses()) {
      setSubmitError('Complete the vehicle expense rows before submitting.');
      return false;
    }
    return true;
  }

  /** `replacementStaysOut`: the press's stays-out answer (Return check), sent with the report for the server's sign check. */
  async function handleSubmit(replacementStaysOut: boolean) {
    if (jobLockedForMe) return;
    if (submitting) return;
    const autoOvertimeEnd = closeRecoveryOvertime();
    if (!submitChecksPass(autoOvertimeEnd)) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const token = getMobileToken();
      // Upload photos before posting the report. A photo the server
      // permanently refuses is durably parked under Sync by the upload helper
      // — `rejected` here is only read for a diagnostic, never re-held.
      const { urls: photoUrls, rejected: rejectedPhotos } = await uploadVisitPhotos(token);
      const checklistUploaded = token ? await checklist.uploadChecklistPhotos(token) : {};
      // Upload per-expense receipts — untouched blank rows are dropped by the payload.
      const expenseRows = token ? await expenses.uploadExpensePhotos(token) : form.expenses;
      const reportPayload = buildReportPayload({
        form,
        clientReportId,
        visitSeq: assignedPairSeqRef.current,
        replacementDecision,
        expenseRows,
        // A tier the visit no longer qualifies for is dropped, total re-derived.
        claim: claimPayload(form, claimEligibility),
        autoOvertimeEnd,
        outcome: vehicleOutcome,
        photoUrls,
        checklistUploaded,
        replacementStaysOut,
      });
      if (rejectedPhotos.length > 0) {
        console.warn(
          `[detailing report] ${rejectedPhotos.length} photo(s) refused — parked under Sync (needs attention)`,
        );
        setFlash(rejectedPhotoMessage(rejectedPhotos), 'warning');
      }
      await sendReport(reportPayload, {
        picked: photos.length + countPhotos(checklist.checklist), uploaded: photoUrls.length + countPhotos(checklistUploaded),
        rejected: rejectedPhotos.length, alreadySaved: currentVisitSaved.length + countPhotos(checklist.savedChecklist), hadToken: Boolean(token),
      });
    } catch (err) {
      // Voucher stages unsigned: say which and link to it — the form stays open to fix it.
      if (err instanceof MobileApiError && err.code === SIGNATURES_MISSING_CODE) return signGates.refuseFromServer(err.message);
      // 409 = already finished here (e.g. the report was filed on an earlier
      // visit to this page). Lock instead of offering another attempt.
      if (err instanceof MobileApiError && err.status === 409) setServerLocked(true);
      setSubmitError(err instanceof MobileApiError ? err.message : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  /** Send (or queue) the report, then leave a receipt — see sendDetailingReport. */
  async function sendReport(reportPayload: ReturnType<typeof buildReportPayload>, tally: UploadTally) {
    const receipt = detailingReceiptBase({
      isRecovery: isRecoveryVisit, plate: form.vehicleNumber, detailNo: form.detailNo, assignmentId, clientReportId,
      pairs: workshopPairs, claim: claimPayload(form, claimEligibility), evidence: uploadEvidence(tally),
    });
    await sendDetailingReport({
      assignmentId, clientReportId, payload: reportPayload, outcome: vehicleOutcome, homePath, pathname,
      replace: (path) => router.replace(path),
      onScopeOnly: () => { setScopeCompleted(true); setScopeSubmitted(true); },
      receipt,
    });
  }

  // ── Amend claim (filed visit) ─────────────────────────────────────────────

  // Offered on the completed (locked) view only — review mode stays read-only.
  const amend = useAmendClaim({
    assignmentId,
    report: effectiveReport,
    locked: fieldsLocked,
    reviewMode,
    onAmended: () => {
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] }).catch(console.error);
      router.replace(homePath);
    },
  });

  // ── Presentation: identity, sections, next action ─────────────────────────

  const backButton = <MobileBackButton onClick={() => router.back()} label="Go back" />;
  // The view's reading check uses the Start-sheet reading; the typed
  // recovery-lane value only feeds the Vehicle section's editor.
  const mileageInfo = mileage.info(notStarted);
  const view = deriveDetailingView({
    form,
    fieldErrors,
    rules: formRules,
    jobStatus,
    isCompleted,
    reopenStatus,
    isReadyReturn,
    anyPairOutstanding,
    hasAssignedScope,
    submitError,
    workshopPairs,
    visit: visitFlags,
    job: jobFlags,
    milestones: { visitStarted, visitCollected, visitReturned, visitDelivered },
    attendedBy,
    meFullName: mobileUser?.fullName,
    scopeCompleted,
    scopeSubmitted,
    reviewMode,
    mileageRequired,
    currentKm: mileageInfo.currentKm,
    expenseErrors: expenses.expenseErrors,
    outcome: vehicleOutcome,
    photos,
    checklistPicks: checklist.checklist,
    early,
    claimEligibility,
    signGates,
    agreement: { toSign: agreementGate.toSign, pending: agreementGate.pending },
  });

  // ── Loading skeleton ──────────────────────────────────────────────────────

  if (prefillLoading) {
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader title={view.formTitle} leading={backButton} />
        <div className="flex flex-1 items-center justify-center py-20">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title={view.formTitle}
        leading={backButton}
        actions={
          <>
            <SyncIndicator />
            <StartAccidentButton variant="header" origin={{ jobId: assignmentId }} />
          </>
        }
      />

      <form onSubmit={submitGuarded} className="flex-1" noValidate>
        <DetailingFormBody
          notices={{ prefillError, scopeSubmitted, reviewMode, mileageNotice: mileageRefusal.notice }}
          departResult={<DepartResult early={early} started={!notStarted} />}
          header={{ identity: view.identity, sharing: { attended: Boolean(attendedBy), active: locationActive, denied: locationDenied } }}
          sections={view.sections}
          amendPrompt={<AmendClaimPrompt amend={amend} />}
          state={{ form, set, fieldErrors, fieldsLocked, photosLocked, replacementDecision, workshopPairs, openCloseVisit, isRecoveryVisit, reviewMode }}
          jobTypes={jobTypes}
          vehicle={{
            mileage: { ...mileage.info(notStarted), required: view.readingNeeded, onEnter: mileage.openSheet },
            // Live pairs, so "the stage for now" follows Collected / Return this session.
            // Open voucher saves the job first; read-only fields have nothing to save.
            condition: jobCard && (
              <JobConditionBlocks
                card={{ ...jobCard, workshopPairs }}
                ccrName={mobileUser?.fullName ?? ''}
                viewerOnly={jobFlags.viewerOnly}
                onBeforeLeave={async () => fieldsLocked || handleSave()}
                vehicleOutcome={pickedOutcomeOf(form)}
                locked={fieldsLocked}
              />
            ),
            conditionPeek,
          }}
          claim={{ eligibility: claimEligibility }}
          expenses={expenses}
          busy={{ submitting, saving }}
          outcome={{ state: vehicleOutcome, workshops, vendors }}
          rules={formRules}
          photos={{
            previousVisits: previousVisitGroups,
            savedPhotoUrls: currentVisitSaved,
            photos,
            onPhotosChange: setPhotos,
            savedChecklist: checklist.savedChecklist,
            checklist: checklist.checklist,
            onChecklistChange: checklist.pickChecklist,
            submitting,
            saving,
            onRemoveSaved: removeSavedPhoto,
            context: captureContext(form, workshopPairs, assignmentId),
          }}
        />
      </form>

      <VisitActionArea
        reviewMode={reviewMode}
        plan={view.plan}
        openRental={openRentalVisit}
        busy={{ saving, submitting, scopeCompleting, starting, departing: early.departing, ...milestones.busy }}
        feedback={{
          submitError, offlineFlash, savedFlash, requiredHint: view.requiredHint, errorStage: signGates.errorStage(submitError),
          preOpenBlock: milestones.preOpen.block, preOpenWarning: milestones.preOpen.warning,
          agreementHold: milestones.agreementHold,
        }}
        handlers={{
          onReopen: milestones.handleReopen,
          onDepart: early.depart,
          onStart: openStart,
          onCollected: signed('collected', guardCollected(() => void milestones.handleCollected())),
          onDelivered: signed('delivered', guardReplacementDelivery(() => void milestones.handleDelivered())),
          onReturn: signedAfterReadings('return', (o) => void milestones.handleReturn(o)),
          onScopeCompleted: scopeGate
            ? signedAfterReadings(scopeGate, (o) => void handleScopeCompleted(o))
            : guardAllReadings((o) => void handleScopeCompleted(o)),
          onSubmit: submitPress,
          onSave: handleSave,
          onFailed: milestones.handleFailedJob,
        }}
        departStatus={<DepartStatus early={early} started={!notStarted} />}
        stageLink={signGates.linkTarget && {
          target: signGates.linkTarget, onBeforeLeave: async () => fieldsLocked || handleSave(), foreign: signGates.foreignStages,
        }}
        agreementLink={
          agreementGate.toSign || agreementGate.pending || milestones.agreementHold
            ? { assignmentId, onBeforeLeave: async () => fieldsLocked || handleSave() }
            : null
        }
        backToBackNotice={backToBack.done && (
          <BackToBackDoneNotice done={backToBack.done} onBeforeLeave={async () => fieldsLocked || handleSave()} />
        )}
        replacementArrival={
          <ReplacementArrivalCheck
            due={!notStarted && !reviewMode && replacementArrival.due}
            replacementVehicle={form.replacementVehicle}
            disabled={saving || submitting}
            onOpen={replacementArrival.open}
          />
        }
      />

      <StartVehiclePicker
        isOpen={startVehicle.pickerOpen}
        onClose={startVehicle.closePicker}
        customer={{ vehicleNumber: form.vehicleNumber, vehicleModel: form.vehicleModel }}
        replacement={{ vehicleNumber: form.replacementVehicle, vehicleModel: form.replacementVehicleModel }}
        onPick={(role: ReadingRole) => startVehicle.pick(role, mileage.openSheet)}
      />
      <DashboardCheckSheet
        // Remount on a vehicle switch so a half-filled check never carries over.
        key={startVehicle.role}
        isOpen={mileage.sheetOpen}
        onClose={mileage.closeSheet}
        {...startSheetVehicle}
        confirmLabel="Start Job"
        busyLabel="Starting…"
        busy={starting}
        serverError={submitError}
        onSubmit={(check) => void handleStart(check)}
      />
      <DashboardCheckSheet key={replacementSheet.eyebrow} {...replacementSheet} />
      {backToBack.isOpen && (
        <BackToBackSheet
          isOpen
          onClose={backToBack.close}
          jobId={assignmentId}
          customerVehicle={form.vehicleNumber}
          replacementVehicle={form.replacementVehicle}
          company={jobCard?.company ?? null}
          online={online}
          extraBody={majorClaimStamp}
          onConfirmed={onBackToBackConfirmed}
        />
      )}
      <DashboardCheckSheet key="collected-customer" {...customerSheet} />
    </div>
  );
}
