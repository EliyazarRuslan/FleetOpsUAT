'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Spinner from '@/components/ui/spinner';
import { rejectedPhotoMessage, type PickedPhoto, type RejectedPhoto } from '@/lib/mobile/photoUpload';
import { setFlash } from '@/lib/mobile/flash';
import { uploadDetailingPhotos, uploadDetailingPhotosDetailed } from './_lib/uploadDetailingPhotos';
import { startPayload, uploadStartCheckPhoto } from './_lib/startCheck';
import { startSheetVehicleProps } from './_lib/startSheet';
import StartVehiclePicker from './_components/start/StartVehiclePicker';
import { hydrateDraft, splitJobTypes } from './_lib/draftHydration';
import { loadDetailingCard } from './_lib/loadDetailingCard';
import { EMPTY_FORM, nowSgClock } from './_lib/formDefaults';
import {
  canAddJobTypeRow,
  deriveJobFlags,
  deriveVisitFlags,
  recoveryOtAutoStartDue,
} from './_lib/detailingFormFlags';
import { submitLockedByOutstandingPairs } from './_lib/submitFooterMode';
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
import type { ReadingRole } from '@/lib/vehicleReadings';
import { useStartMileage } from './_lib/useStartMileage';
import { claimPayload, useClaimEligibility } from './_lib/claimEligibility';
import { DETAIL_REASON_MESSAGE, detailReasonMissing } from './_lib/claimValidation';
import { clearStableClientId } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { todaySg } from '@/lib/sgTime';
import { OVERTIME_PAIR_MESSAGE, overtimePairIncomplete } from '@/lib/overtime';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { JOB_TYPE_OPTIONS } from './_components/constants';
import { deriveTripAllowance } from './_components/tripAllowance';
import type { FormState, VehicleExpenseRow } from './_components/types';
import { buildExpensePayload } from './_lib/buildExpensePayload';
import VehicleExpensesSection from './_components/VehicleExpensesSection';
import JobSection from './_components/JobSection';
import VehicleSection from './_components/VehicleSection';
import CustomerSection from './_components/CustomerSection';
import ScheduleSection from './_components/ScheduleSection';
import ClaimAllowanceSection from './_components/ClaimAllowanceSection';
import { AmendClaimPrompt } from './_components/AmendClaimSheet';
import { useAmendClaim } from './_lib/useAmendClaim';
import NotesSection from './_components/NotesSection';
import VehicleOutcomeSection from './_components/VehicleOutcomeSection';
import { deriveVehicleOutcome, staysOnPageAfterSubmit } from './_lib/vehicleOutcome';
import { useWorkshopList } from '@/lib/mobile/useWorkshopList';
import { useTowVendorNames } from '@/lib/mobile/useTowVendorNames';
import PhotosSection from './_components/PhotosSection';
import { EMPTY_PICKED_CHECKLIST, type PickedChecklist } from './_lib/pickedChecklist';
import FormNotices from './_components/FormNotices';
import ReviewOnlyFooter from './_components/ReviewOnlyFooter';
import {
  CHECKLIST_CATEGORIES,
  EMPTY_CHECKLIST,
  type ChecklistCategory,
  type ChecklistPhotos,
} from '@/lib/detailingChecklist';
import SubmitFooter from './_components/SubmitFooter';
import { EarlyJobDepartBar } from './_components/EarlyJobBar';
import { useEarlyJobDepart } from './_lib/useEarlyJobDepart';
import type { EarlyJobView } from '@/lib/claims/earlyStart';

/** Request-body flag for Return / Completed Job: the replacement stays with
 *  the customer on this visit (card said so, or the CCR just declared it on
 *  the RETURN sheet — the guard hands the final value to the action). */
function replacementStaysOutBody(o?: GuardedActionOptions): { replacementStaysOut?: true } {
  return o?.replacementStaysOut ? { replacementStaysOut: true } : {};
}

// ── Page component ────────────────────────────────────────────────────────────

// react-doctor-disable-next-line react-doctor/no-giant-component, react-doctor/prefer-useReducer -- every form section is already extracted to ./_components; the remaining bulk is the offline-idempotency / draft-save / photo-upload handlers (prefill, start, reopen, save, submit) and the job-type callbacks, which must stay in the parent that owns the form state; the useState pile mirrors the offline draft-save serialization shape
export default function DetailingFormPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Record id lives in the query string (?id=) so both routes below are static
  // pages the service worker precaches — see src/lib/mobile/routes.ts.
  const assignmentId = searchParams.get('id') ?? '';
  // This form is served on two routes: /m/assignments/detailing (Jobs
  // tab) and its /m/recoveries/job alias (Recovery tab). Leaving the
  // page must return to the tab it was opened from.
  const homePath = pathname.startsWith('/m/recoveries') ? '/m/recoveries' : '/m/assignments';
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
  // to read it before deciding: every section is read-only and the footer
  // offers no Save/Start (the tappable contact number is the one action).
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
  // Vehicle Checklist condition shots — pending picks per category, plus the
  // already-uploaded URLs restored from the job card.
  const [checklist, setChecklist] = useState<PickedChecklist>(EMPTY_PICKED_CHECKLIST);
  const [savedChecklist, setSavedChecklist] = useState<ChecklistPhotos>({ ...EMPTY_CHECKLIST });
  // Receipt photos picked per expense row (parallel to form.expenses) —
  // blobs can't live in FormState (the draft must stay JSON-serializable).
  const [expensePhotos, setExpensePhotos] = useState<PickedPhoto[][]>([]);
  const [expenseErrors, setExpenseErrors] = useState<(string | null)[]>([]);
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
  const [reopening, setReopening] = useState(false);

  // Per-CCR job number (e.g. CRSVC00037-01) when this CCR is assigned to a
  // specific workshop pair — display only, never written back.

  // Planner Workshop & Job Scope pairs — read-only mirror of the web rows;
  // when present they replace the legacy job-type selector.
  const [workshopPairs, setWorkshopPairs] = useState<MobileWorkshopPair[]>([]);
  // Planner replacement decision — 'NONE' hides the replacement fields.
  const [replacementDecision, setReplacementDecision] = useState<string | null>(null);
  // Early Job $25 view from the cached card — the claim query refreshes it.
  const [cardEarlyJob, setCardEarlyJob] = useState<EarlyJobView | null>(null);
  // Per-visit Start state — null when the caller has no outstanding pair
  // (legacy jobs fall back to the job-level attendedBy gate).
  const [visitStarted, setVisitStarted] = useState<boolean | null>(null);
  // Odometer for the Start gate — see useStartMileage.
  const formRules = useFormRules();
  const mileage = useStartMileage();
  const { hydrate: hydrateMileage } = mileage;
  // Replacement fields from the job card — feeds useReplacementChecks. Set in
  // the same prefill batch as `prefillLoading` — the once-per-load auto-start
  // effect reads `replacementTracked` from that render, so keep it batched.
  const [replacementCard, setReplacementCard] = useState<ReplacementCardFields>({});
  // Per-visit Collected state — CCR physically collected the vehicle.
  const [visitCollected, setVisitCollected] = useState<boolean | null>(null);
  const [collecting, setCollecting] = useState(false);
  // Per-visit Return state — CCR handed the vehicle back (Ready-To-Return leg).
  const [visitReturned, setVisitReturned] = useState<boolean | null>(null);
  const [returning, setReturning] = useState(false);
  // Per-visit Delivered state — CCR handed the vehicle to the customer.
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

  // ── Per-visit photos + leg type ───────────────────────────────────────────
  // Current visit = first outstanding pair assigned to me; earlier pairs
  // render read-only; Open/Close Rental legs change the action set. See
  // deriveVisitFlags for the rules.
  const {
    currentVisitPair,
    currentVisitSaved,
    previousVisitGroups,
    openCloseVisit,
    openRentalVisit,
    closeRentalVisit,
  } = deriveVisitFlags(workshopPairs, savedPhotoUrls);
  // Which vehicle the Start reads + what each visit already had read — see useStartVehicle.
  const startVehicle = useStartVehicle(currentVisitPair?.seq);
  const { hydrate: hydrateStartVehicle } = startVehicle;
  const [delivering, setDelivering] = useState(false);
  const [failing, setFailing] = useState(false);

  // ── Lock / start / recovery gates ─────────────────────────────────────────
  // Read-only lock, Start gate, recovery-lane holder/viewer rules and the
  // replacement-decision Start block — see deriveJobFlags for the rules
  // (mirrors the server's deriveDetailingLock).
  const {
    jobLockedForMe,
    notStarted,
    isRecoveryLane,
    isRecoveryVisit,
    replDecisionPending,
    fieldsLocked,
    leadCheckPending,
    suppressAutoStart,
    scopeLocked,
    showReturn,
    startBlockedReason,
    manualStart,
    photosLocked,
  } = deriveJobFlags({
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


  // Passive location sharing while the job is actively being worked
  // (loaded, not finished, and Start pressed → attendedBy set).
  const { active: locationActive, denied: locationDenied } = useLocationStream({
    enabled: !prefillLoading && !jobLockedForMe && Boolean(attendedBy),
    vehicle: form.vehicleNumber || null,
    jobId: assignmentId,
  });

  // ── Prefill from assignments ───────────────────────────────────────────────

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
      setIsCompleted(card.status === 'COMPLETED');
      setIsReadyReturn(card.status === 'READY_RETURN');
      setJobStatus(card.status ?? null);
      setAnyPairOutstanding(card.anyPairOutstanding ?? false);
      setReopenStatus(card.reopenStatus ?? null);
      const detailNo = card.detailNo ?? card.jobRef ?? '';
      const draftPatch = hydrateDraft(card.draft);
      setForm((prev) => ({
        ...prev,
        detailingJobId: card.id,
        dispatchId: card.dispatchId,
        vehicleNumber: card.vehicleNumber ?? '',
        vehicleModel: card.vehicleModel ?? '',
        addressOfDetail: card.addressOfDetail ?? '',
        purposeOfDetail: splitJobTypes(card.purposeOfDetail),
        jobPic: card.jobPic ?? '',
        replacementVehicle: card.replacementVehicle ?? '',
        replacementVehicleModel: card.replacementVehicleModel ?? '',
        startTime: card.startTime ?? '',
        timeSlot: card.timeSlot ?? '',
        userName: card.userName ?? '',
        contactNumber: card.contactNumber ?? '',
        obuNumber: card.obuNumber ?? '',
        fuelType: card.fuelType ?? '',
        replacementFuelType: card.replacementFuelType ?? '',
        company: card.company ?? '',
        remarks: card.remarks ?? '',
        // Each visit writes its own Action Taken (job column = latest). Only a
        // completed job shows the stored text; an open one starts blank so a
        // later visit cannot submit on the previous CCR's words.
        actionTaken: card.status === 'COMPLETED' ? card.actionTaken ?? '' : '',
        detailDate: card.detailDate ? card.detailDate.slice(0, 10) : todaySg(),
        // A saved mid-job draft restores the exact form state — it wins over
        // the job-card values for every field it carries. (OBU + fuel type
        // are fleet-sourced read-only fields — excluded from hydrateDraft so
        // the fleet master always wins.)
        ...draftPatch,
        // The planner's replacement assignment is authoritative: a draft saved
        // BEFORE the CCE assigned the plate carries '' and would blank it out.
        // When the job has a plate, it wins; the draft only fills a blank job.
        ...(card.replacementVehicle
          ? {
              replacementVehicle: card.replacementVehicle,
              replacementVehicleModel: card.replacementVehicleModel ?? '',
            }
          : {}),
        // Detail No. is the CRSVC running number from the dispatch/job ref.
        // Keep it stable even if an older draft had a blank manual value.
        detailNo,
      }));
      // Trip allowance is derived (claims replace the per-detail default) —
      // recompute from the restored claims so a stale drafted value never wins.
      setForm((prev) => ({ ...prev, totalTripAllowance: deriveTripAllowance(prev) }));
      // Parallel per-row receipt picker state must match the restored rows.
      setExpensePhotos((draftPatch.expenses ?? []).map(() => []));
      setExpenseErrors((draftPatch.expenses ?? []).map(() => null));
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
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); assignmentId, queryClient, logout, router are the only reactive values (setState/mobileApi/module helpers are stable, queryClient identity is stable per provider, hydrateMileage/hydrateStartVehicle are stable useCallbacks); intentionally narrow so prefill re-runs only on id change
  }, [assignmentId, queryClient, logout, router, hydrateMileage, hydrateStartVehicle]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async prefill sets state on completion; pre-existing pattern, flagged after react-hooks plugin bump
    void prefill();
  }, [prefill]);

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

  // Replacement dashboard checks (handover / return) — see useReplacementChecks.
  const {
    guard: guardReplacement,
    guardDelivery: guardReplacementDelivery,
    sheet: replacementSheet,
    tracked: replacementTracked,
  } = useReplacementChecks({
    assignmentId,
    replacementVehicle: form.replacementVehicle,
    replacementFuelType: form.replacementFuelType,
    replacementDecision,
    isRecoveryLane,
    rentalLegs: [openRentalVisit, closeRentalVisit, openCloseVisit],
    isReadyReturn,
    replacementStaysOut: Boolean(replacementCard.replacementKeptThisVisit),
    card: { ...replacementCard, replacementReadAtStartThisVisit: startVehicle.replacementReadAtStart },
  });

  // Customer-vehicle check at Collected (and the Completed Job / Submit
  // fallback) for a visit whose Start read the replacement — see useCustomerCheck.
  const { guard: guardCustomer, sheet: customerSheet } = useCustomerCheck({
    assignmentId,
    vehicleNumber: form.vehicleNumber,
    fuelType: form.fuelType,
    service: mileage.service,
    jobKm: mileage.jobKm,
    visitSeq: startVehicle.visitSeq,
    readThisVisit: startVehicle.customerRead,
    started: !notStarted,
    isRecoveryLane,
    rentalLegs: [openRentalVisit, closeRentalVisit, openCloseVisit],
    onFiled: mileage.record,
  });
  // Completed Job / Submit: whichever vehicle is still unread gets asked, customer first.
  const guardAllReadings = (action: GuardedAction) => guardCustomer(guardReplacement(action));

  // Which $12/$25/$40 tier this visit may claim (server-checked again on submit).
  const claimEligibility = useClaimEligibility({
    assignmentId, loading: prefillLoading, locked: fieldsLocked, reviewMode, unstarted: notStarted, fallbackEarlyJob: cardEarlyJob,
  });
  const departLane = !isRecoveryLane && !reviewMode;
  // Depart (Early Job $25) — never on the recovery lane (SRT) or in review.
  const early = useEarlyJobDepart({
    assignmentId,
    visitKey: currentVisitPair ? String(currentVisitPair.seq) : undefined,
    view: departLane ? claimEligibility.earlyJob ?? null : null,
    awaitingServer: departLane && notStarted && claimEligibility.status === 'loading',
  });

  // ── Job type rows ─────────────────────────────────────────────────────────

  function setJobTypeAt(index: number, value: string) {
    setForm((prev) => ({
      ...prev,
      purposeOfDetail: prev.purposeOfDetail.map((v, i) => (i === index ? value : v)),
    }));
  }

  function addJobTypeRow() {
    setForm((prev) => ({
      ...prev,
      purposeOfDetail: [...prev.purposeOfDetail, ''],
    }));
  }

  function removeJobTypeRow(index: number) {
    setForm((prev) => {
      const next = prev.purposeOfDetail.filter((_, i) => i !== index);
      return { ...prev, purposeOfDetail: next.length > 0 ? next : [''] };
    });
  }

  /**
   * Options for a given row — already-chosen values in OTHER rows are
   * filtered out so duplicates can't be selected. A legacy/free-form value
   * not present in JOB_TYPE_OPTIONS is kept so hydrated rows still display.
   */
  function jobTypeOptionsFor(index: number): typeof JOB_TYPE_OPTIONS {
    const chosenElsewhere = new Set(
      form.purposeOfDetail.filter((v, i) => i !== index && v),
    );
    const options = JOB_TYPE_OPTIONS.filter((opt) => !chosenElsewhere.has(opt.value));
    const current = form.purposeOfDetail[index];
    if (current && !options.some((opt) => opt.value === current)) {
      return [{ label: current, value: current }, ...options];
    }
    return options;
  }

  const canAddJobType = canAddJobTypeRow(form.purposeOfDetail);

  // ── Vehicle expense rows ──────────────────────────────────────────────────

  function setExpenseRow(index: number, patch: Partial<VehicleExpenseRow>) {
    setForm((prev) => ({
      ...prev,
      expenses: prev.expenses.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    }));
    setExpenseErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  function addExpenseRow() {
    setForm((prev) => ({
      ...prev,
      expenses: [...prev.expenses, { type: '', amount: '', billable: '', ccrClaim: '', photoUrls: [], forVehicle: '' }],
    }));
    setExpensePhotos((prev) => [...prev, []]);
    setExpenseErrors((prev) => [...prev, null]);
  }

  function removeExpenseRow(index: number) {
    setForm((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((_, i) => i !== index),
    }));
    setExpensePhotos((prev) => prev.filter((_, i) => i !== index));
    setExpenseErrors((prev) => prev.filter((_, i) => i !== index));
  }

  function setExpenseRowPhotos(index: number, picked: PickedPhoto[]) {
    setExpensePhotos((prev) => {
      const next = [...prev];
      while (next.length <= index) next.push([]);
      next[index] = picked;
      return next;
    });
    setExpenseErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  /** A row the user hasn't touched at all — ignored on save/submit. */
  function isEmptyExpense(r: VehicleExpenseRow, index: number): boolean {
    return (
      !r.type && !r.amount.trim() && r.billable === '' && r.ccrClaim === '' &&
      r.photoUrls.length === 0 && (expensePhotos[index]?.length ?? 0) === 0
    );
  }

  /** Validate filled expense rows — Type/Amount/Billable/CCR Claim required;
   *  a billable expense needs at least one receipt photo. */
  function validateExpenses(): boolean {
    const errors = form.expenses.map((r, i) => {
      if (isEmptyExpense(r, i)) return null;
      if (!r.type) return 'Select the expense type.';
      const amount = Number.parseFloat(r.amount);
      if (!Number.isFinite(amount) || amount <= 0) return 'Enter the amount.';
      if (r.billable === '') return 'Choose whether this is billable to the customer.';
      if (r.ccrClaim === '') return 'Choose whether this is a CCR claim.';
      if (r.billable === 'YES' && r.photoUrls.length === 0 && (expensePhotos[i]?.length ?? 0) === 0) {
        return 'Attach a receipt photo for a billable expense.';
      }
      return null;
    });
    setExpenseErrors(errors);
    return errors.every((e) => e === null);
  }

  /** Upload the pending Vehicle Checklist picks per category. Returns the
   *  uploaded URLs by category — empty when nothing was pending (or offline,
   *  where the picks are queued by the uploader instead). */
  async function uploadChecklistPhotos(
    token: string,
  ): Promise<Partial<Record<ChecklistCategory, string[]>>> {
    const out: Partial<Record<ChecklistCategory, string[]>> = {};
    const uploaded = await Promise.all(
      CHECKLIST_CATEGORIES.map(async (cat) => {
        if (checklist[cat].length === 0) return [cat, [] as string[]] as const;
        return [cat, await uploadDetailingPhotos(checklist[cat], token, form.vehicleNumber, assignmentId)] as const;
      }),
    );
    for (const [cat, urls] of uploaded) {
      if (urls.length > 0) out[cat] = urls;
    }
    return out;
  }

  /** Fold freshly-uploaded checklist URLs into the saved strip and clear the
   *  uploaded picks so a re-save doesn't duplicate uploads. */
  function commitChecklistUploads(uploaded: Partial<Record<ChecklistCategory, string[]>>) {
    if (Object.keys(uploaded).length === 0) return;
    setSavedChecklist((prev) => {
      const next = { ...prev };
      for (const cat of CHECKLIST_CATEGORIES) {
        const urls = uploaded[cat];
        if (urls && urls.length > 0) next[cat] = [...new Set([...prev[cat], ...urls])];
      }
      return next;
    });
    setChecklist((prev) => {
      const next = { ...prev };
      for (const cat of CHECKLIST_CATEGORIES) {
        if (uploaded[cat] && uploaded[cat].length > 0) next[cat] = [];
      }
      return next;
    });
  }

  /** Upload each row's pending receipt photos and fold the URLs into the row.
   *  Returns the updated rows (also written into form state). */
  /** Detach a saved photo/video from this job (wrong file). Server strips it
   *  from photo_urls / checklist / visit pairs; mirror that locally so the
   *  thumbnail vanishes without a refetch. */
  async function removeSavedPhoto(url: string): Promise<void> {
    await mobileApi.del(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/photos`, { url });
    setSavedPhotoUrls((prev) => withoutUrl(prev, url));
    setSavedChecklist((prev) => checklistWithoutUrl(prev, url));
    setWorkshopPairs((prev) => pairsWithoutUrl(prev, url));
  }

  async function uploadExpensePhotos(token: string): Promise<VehicleExpenseRow[]> {
    const updated = await Promise.all(
      form.expenses.map(async (row, i) => {
        const picked = expensePhotos[i] ?? [];
        if (picked.length === 0) return row;
        const urls = await uploadDetailingPhotos(picked, token, form.vehicleNumber, assignmentId);
        return urls.length > 0
          ? { ...row, photoUrls: [...new Set([...row.photoUrls, ...urls])] }
          : row;
      }),
    );
    setForm((prev) => ({ ...prev, expenses: updated }));
    setExpensePhotos(updated.map(() => []));
    return updated;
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

  // ── Submit ─────────────────────────────────────────────────────────────────

  /** Local mirror of a start — identical for a sent and a queued start. */
  function applyStart(res: { attendedBy: string; detailDate?: string; startTime?: string }) {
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
      setOfflineFlash(true);
      setTimeout(() => setOfflineFlash(false), 4000);
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
      );
    } finally {
      setStarting(false);
    }
  }

  // Every visit Start needs an odometer reading except on the recovery lane,
  // where the SRT moves before reaching the vehicle.
  const mileageRequired = notStarted && !isRecoveryLane;
  // With a tracked replacement the CCR first picks which vehicle they are with.
  const openStart = () => (mileageRequired ? startVehicle.begin(replacementTracked, mileage.openSheet) : void handleStart());
  const startSheetVehicle = startSheetVehicleProps(startVehicle.role, {
    customer: { vehicleNumber: form.vehicleNumber, fuelType: form.fuelType, service: mileage.service, jobKm: mileage.jobKm },
    replacement: { vehicleNumber: form.replacementVehicle, fuelType: form.replacementFuelType, card: replacementCard },
  });

  // The job starts the moment the CCR opens it — no Start Job press. Where a
  // reading is required the Start sheet opens instead (Start fires from it). Fires
  // once per page load; on failure the footer falls back to a manual Start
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

  // Delivered: the CCR arrived at the customer's place and handed the
  // vehicle over — records the milestone (photos optional; they attach when
  // present). Completion is the separate Submit Job press. On the Open-Close
  // leg the same press also collects the close-rental vehicle back.
  async function handleDelivered() {
    if (delivering || visitDelivered || scopeCompleted) return;
    setSubmitError('');
    setDelivering(true);
    try {
      const token = getMobileToken();
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token, form.vehicleNumber, assignmentId);
      }
      const res = await mobileApi.post<{ delivered: boolean; visitCompleted?: boolean }>(
        `/api/mobile/assignments/${assignmentId}/delivered`,
        photoUrls.length > 0 ? { photoUrls } : {},
      );
      // Delivered used to be the only Open Rental action — persist remarks
      // here so notes are not lost when the CCR never sees a Save button.
      try {
        await mobileApi.post(`/api/mobile/assignments/${assignmentId}/save`, {
          remarks: form.remarks,
          actionTaken: form.actionTaken,
          ...(photoUrls.length > 0 ? { photoUrls } : {}),
        });
      } catch (saveErr) {
        console.error('[mobile delivered] remarks save failed:', saveErr);
      }
      if (photos.length > 0 && photoUrls.length > 0) setPhotos([]);
      setVisitDelivered(true);
      if (openCloseVisit) setVisitCollected(true);
      const completesVisit = res?.visitCompleted === true;
      // Mirror locally onto the current pair; an Open Rental delivery also
      // closes the visit and advances to the next outstanding one (same
      // shape as handleScopeCompleted).
      const idx = workshopPairs.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
      if (idx >= 0) {
        const updated = workshopPairs.map((p, i) =>
          i === idx
            ? {
                ...p,
                delivered: true,
                ...(openCloseVisit ? { collected: true } : {}),
                ...(completesVisit ? { completed: true } : {}),
                photos: [...new Set([...p.photos, ...photoUrls])],
              }
            : p,
        );
        setWorkshopPairs(updated);
        if (completesVisit) {
          const nextOut = updated.find((p) => p.mine && !p.completed && !p.unsuccessful);
          setVisitStarted(nextOut ? nextOut.started : null);
          setVisitCollected(nextOut ? nextOut.collected : null);
          setVisitReturned(nextOut ? nextOut.returned : null);
          setVisitDelivered(nextOut ? nextOut.delivered : null);
          setScopeCompleted(!nextOut);
        }
      } else if (completesVisit) {
        setScopeCompleted(true);
      }
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to mark the vehicle delivered. Please try again.',
      );
    } finally {
      setDelivering(false);
    }
  }

  // Failed Job (Open Rental only): the handover could not happen — marks the
  // visit FAILED (planner semantics: unsuccessful flag + permanent failure
  // record, assignment freed), closes this CCR's dispatch and leaves the page.
  async function handleFailedJob(reason: string) {
    if (failing) return;
    setSubmitError('');
    setFailing(true);
    try {
      await mobileApi.post<{ failed: boolean }>(
        `/api/mobile/assignments/${assignmentId}/failed`,
        reason ? { reason } : {},
      );
      router.replace(homePath);
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to mark the job as failed. Please try again.',
      );
      setFailing(false);
    }
  }

  // Collected: the CCR physically collected the vehicle for this visit —
  // stamps the pair + logs a MOBILE_COLLECTED event for the CCE timeline.
  async function handleCollected() {
    if (collecting || visitCollected) return;
    setSubmitError('');
    setCollecting(true);
    try {
      const res = await mobileApi.post<{ visitCompleted?: boolean }>(
        `/api/mobile/assignments/${assignmentId}/collected`,
        {},
      );
      setVisitCollected(true);
      const completesVisit = res?.visitCompleted === true;
      // Mirror onto the local pair state so the scope rows stay consistent.
      // A Close Rental collection also completes the visit and advances to
      // the next outstanding one (same shape as Delivered).
      const idx = workshopPairs.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
      if (idx >= 0) {
        const updated = workshopPairs.map((p, i) =>
          i === idx
            ? { ...p, collected: true, ...(completesVisit ? { completed: true } : {}) }
            : p,
        );
        setWorkshopPairs(updated);
        if (completesVisit) {
          const nextOut = updated.find((p) => p.mine && !p.completed && !p.unsuccessful);
          setVisitStarted(nextOut ? nextOut.started : null);
          setVisitCollected(nextOut ? nextOut.collected : null);
          setVisitReturned(nextOut ? nextOut.returned : null);
          setVisitDelivered(nextOut ? nextOut.delivered : null);
          setScopeCompleted(!nextOut);
        }
      }
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to mark the vehicle collected. Please try again.',
      );
    } finally {
      setCollecting(false);
    }
  }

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

  // Return: the CCR handed the vehicle back on this visit (Ready-To-Return
  // leg) — stamps the pair + logs a MOBILE_RETURNED event for the CCE
  // timeline. The server rejects a return before the visit was collected.
  async function handleReturn(o?: GuardedActionOptions) {
    if (returning || visitReturned) return;
    setSubmitError('');
    setReturning(true);
    try {
      await mobileApi.post(`/api/mobile/assignments/${assignmentId}/return`, {
        ...replacementStaysOutBody(o),
        ...majorClaimStamp(),
      });
      setVisitReturned(true);
      // Mirror onto the local pair state so the scope rows stay consistent.
      setWorkshopPairs((prev) => {
        const idx = prev.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
        if (idx < 0) return prev;
        return prev.map((p, i) => (i === idx ? { ...p, returned: true } : p));
      });
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to mark the vehicle returned. Please try again.',
      );
    } finally {
      setReturning(false);
    }
  }

  // Reopen: request approval to reopen a completed job — flips the footer to
  // the amber PENDING APPROVAL state once the request is accepted.
  async function handleReopen() {
    if (reopening) return;
    setSubmitError('');
    setReopening(true);
    try {
      await mobileApi.post<{ reopenStatus: string }>(
        `/api/mobile/assignments/${assignmentId}/reopen`,
        {},
      );
      setReopenStatus('PENDING');
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to request reopen. Please try again.',
      );
    } finally {
      setReopening(false);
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
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token, form.vehicleNumber, assignmentId);
      }
      const checklistUploaded = token ? await uploadChecklistPhotos(token) : {};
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
      commitChecklistUploads(checklistUploaded);
      // Mirror the completion locally: current visit pair closes; the next
      // outstanding visit (if any) resets the Start gate + Completed button.
      const idx = workshopPairs.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
      if (idx >= 0) {
        const updated = workshopPairs.map((p, i) =>
          i === idx
            ? { ...p, completed: true, photos: [...new Set([...p.photos, ...photoUrls])] }
            : p,
        );
        setWorkshopPairs(updated);
        const nextOut = updated.find((p) => p.mine && !p.completed && !p.unsuccessful);
        setVisitStarted(nextOut ? nextOut.started : null);
        setVisitCollected(nextOut ? nextOut.collected : null);
        setVisitReturned(nextOut ? nextOut.returned : null);
        setVisitDelivered(nextOut ? nextOut.delivered : null);
        setScopeCompleted(!nextOut);
      } else {
        setScopeCompleted(true);
      }
    } catch (err) {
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
  async function handleSave() {
    if (jobLockedForMe || saving || submitting) return;
    setSubmitError('');
    setSaving(true);
    try {
      const token = getMobileToken();

      // Upload any pending photos so a mid-job save persists them too. A
      // photo the server permanently refuses (413 too-large, etc.) is already
      // durably parked under Sync by the upload helper — `rejectedPhotos` is
      // only read here to surface a message; it is never re-held in state.
      let photoUrls: string[] = [];
      let rejectedPhotos: RejectedPhoto[] = [];
      if (photos.length > 0 && token) {
        const result = await uploadDetailingPhotosDetailed(photos, token, form.vehicleNumber, assignmentId);
        photoUrls = result.urls;
        rejectedPhotos = result.rejected;
      }
      const checklistUploaded = token ? await uploadChecklistPhotos(token) : {};
      const hasChecklist = Object.keys(checklistUploaded).length > 0;

      // Upload per-expense receipt photos and fold their URLs into the rows
      // so the draft (and later restore) carries them.
      const expenseRows = token ? await uploadExpensePhotos(token) : form.expenses;

      // Sync planner-visible fields to their job columns + persist the FULL
      // form state as a draft so reopening the job restores everything.
      const purposeOfDetailCsv = Array.from(
        new Set(
          form.purposeOfDetail.flatMap((v) => {
            const t = v.trim();
            return t ? [t] : [];
          }),
        ),
      ).join(',');
      // Exclude linkage ids from the draft — they must come from the card.
      const draftFields: Record<string, unknown> = { ...form };
      delete draftFields.detailingJobId;
      delete draftFields.dispatchId;
      // Expense rows are objects — the draft schema only allows primitives,
      // so serialize them as a JSON string (hydrateDraft parses it back).
      delete draftFields.expenses;
      draftFields.expensesJson = JSON.stringify(expenseRows);
      const savePayload = {
        remarks: form.remarks,
        actionTaken: form.actionTaken,
        purposeOfDetail: purposeOfDetailCsv,
        detailNo: form.detailNo,
        vehicleNumber: form.vehicleNumber,
        vehicleModel: form.vehicleModel,
        addressOfDetail: form.addressOfDetail,
        jobPic: form.jobPic,
        replacementVehicle: form.replacementVehicle,
        replacementVehicleModel: form.replacementVehicleModel,
        startTime: form.startTime,
        timeSlot: form.timeSlot,
        company: form.company,
        draft: draftFields,
        ...(photoUrls.length > 0 ? { photoUrls } : {}),
        ...(hasChecklist ? { checklistPhotos: checklistUploaded } : {}),
      };

      // Send now, or queue when offline / the link is dead. Either way every
      // photo that DID upload is referenced by the (sent or queued) payload, so
      // the local bookkeeping below is identical; only the confirmation differs.
      const saveOutcome = await submitOrQueue({
        id: `${clientReportId}:save`,
        url: `/api/mobile/assignments/${assignmentId}/save`,
        body: savePayload,
        kind: 'detailing-save',
      });

      // Move uploaded photos into the saved-attachments strip (and onto the
      // current visit's pair — the server attributed them there too).
      if (photoUrls.length > 0) {
        setSavedPhotoUrls((prev) => Array.from(new Set([...prev, ...photoUrls])));
        setWorkshopPairs((prev) => {
          const idx = prev.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
          if (idx < 0) return prev;
          return prev.map((p, i) =>
            i === idx ? { ...p, photos: [...new Set([...p.photos, ...photoUrls])] } : p,
          );
        });
      }
      // Clear the picks: they are now uploaded (URLs above), sitting in the
      // offline queue for replay, or — if the server permanently refused
      // them — durably parked under Sync (never held here; a tab kill would
      // lose it). Re-saving must not upload them again.
      if (photos.length > 0) setPhotos([]);
      if (rejectedPhotos.length > 0) setSubmitError(rejectedPhotoMessage(rejectedPhotos));
      commitChecklistUploads(checklistUploaded);

      if (saveOutcome.status === 'queued') {
        setOfflineFlash(true);
        setTimeout(() => setOfflineFlash(false), 4000);
        return;
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    } catch (err) {
      // 409 = the job (or our part of it) finished while the form was open.
      // Lock rather than invite a retry that can never succeed.
      if (err instanceof MobileApiError && err.status === 409) setServerLocked(true);
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Save failed. Please try again.',
      );
    } finally {
      setSaving(false);
    }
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
  function submitGuarded(e: React.FormEvent) {
    e.preventDefault();
    guardAllReadings(() => void handleSubmit(e))();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (jobLockedForMe) return;
    if (submitting) return;
    // Recovery OT auto-trigger, closing half: the job completes now, so an
    // auto-opened (or hand-opened) overtime block without an end time gets
    // the completion clock.
    let autoOvertimeEnd: string | undefined;
    if (isRecoveryVisit && form.overtimeStart && !form.overtimeEnd) {
      const now = nowSgClock();
      if (now > form.overtimeStart) {
        autoOvertimeEnd = now;
        setForm((prev) => (prev.overtimeEnd === '' ? { ...prev, overtimeEnd: now } : prev));
      }
    }
    if (!validate(autoOvertimeEnd)) return;
    if (detailReasonMissing(form)) {
      setSubmitError(DETAIL_REASON_MESSAGE);
      return;
    }
    if (!validateExpenses()) {
      setSubmitError('Complete the vehicle expense rows before submitting.');
      return;
    }

    setSubmitError('');
    setSubmitting(true);

    try {
      const token = getMobileToken();

      // Upload photos before posting the report. A photo the server
      // permanently refuses (413 too-large, etc.) is durably parked under
      // Sync by the upload helper — `rejectedPhotos` here is only read for a
      // diagnostic log, never re-held in this form's state.
      let photoUrls: string[] = [];
      let rejectedPhotos: RejectedPhoto[] = [];
      if (photos.length > 0 && token) {
        const result = await uploadDetailingPhotosDetailed(photos, token, form.vehicleNumber, assignmentId);
        photoUrls = result.urls;
        rejectedPhotos = result.rejected;
      }
      const checklistUploaded = token ? await uploadChecklistPhotos(token) : {};
      const hasChecklist = Object.keys(checklistUploaded).length > 0;

      // Upload per-expense receipts and build the expenses payload —
      // untouched blank rows are dropped.
      const expenseRows = token ? await uploadExpensePhotos(token) : form.expenses;
      const noReplacement = replacementDecision === 'NONE';
      const vehicleExpenses = buildExpensePayload(expenseRows, {
        userVehicle: form.vehicleNumber,
        replacementVehicle: noReplacement ? '' : form.replacementVehicle,
      });

      // A tier the visit no longer qualifies for is dropped, total re-derived.
      const { majorJobClaim, totalTripAllowance } = claimPayload(form, claimEligibility);

      // Persist multi-select job types as a CSV string ("Servicing,Other") —
      // backward compatible with single-value rows.
      const purposeOfDetail = Array.from(
        new Set(
          form.purposeOfDetail.flatMap((v) => {
            const t = v.trim();
            return t ? [t] : [];
          }),
        ),
      ).join(',');

      const reportPayload = {
        clientReportId,
        detailingJobId: form.detailingJobId || undefined,
        visitSeq: assignedPairSeqRef.current ?? undefined,
        dispatchId: form.dispatchId || undefined,
        detailNo: form.detailNo || undefined,
        vehicleNumber: form.vehicleNumber || undefined,
        vehicleModel: form.vehicleModel || undefined,
        addressOfDetail: form.addressOfDetail || undefined,
        purposeOfDetail: purposeOfDetail || undefined,
        jobPic: form.jobPic || undefined,
        replacementVehicle: form.replacementVehicle || undefined,
        replacementVehicleModel: form.replacementVehicleModel || undefined,
        detailDate: form.detailDate || undefined,
        startTime: form.startTime || undefined,
        timeSlot: form.timeSlot || undefined,
        reference: form.reference || undefined,
        userName: form.userName || undefined,
        contactNumber: form.contactNumber || undefined,
        fuelType: form.fuelType || undefined,
        vepNumber: form.vepNumber.trim() || undefined,
        replacementVepNumber: noReplacement ? undefined : form.replacementVepNumber.trim() || undefined,
        replacementFuelType: form.replacementFuelType || undefined,
        company: form.company || undefined,
        numberOfDetail: parseInt(form.numberOfDetail, 10) || 1,
        detailReason: form.detailReason.trim() || undefined,
        majorJobClaim,
        totalTripAllowance,
        // Overtime: the times and reason only — the server derives the hours
        // from the pair so its stored value can't drift from the times.
        overtimeStart: form.overtimeStart || undefined,
        overtimeEnd: form.overtimeEnd || autoOvertimeEnd || undefined,
        overtimeReason: form.overtimeReason.trim() || undefined,
        remarks: form.remarks || undefined,
        actionTaken: form.actionTaken.trim() || undefined,
        vehicleOutcome: vehicleOutcome.payload,
        workshopName: vehicleOutcome.workshopPayload,
        towVendor: vehicleOutcome.vendorPayload,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        checklistPhotos: hasChecklist ? checklistUploaded : undefined,
        vehicleExpenses: vehicleExpenses.length > 0 ? vehicleExpenses : undefined,
      };

      if (rejectedPhotos.length > 0) {
        console.warn(
          `[detailing report] ${rejectedPhotos.length} photo(s) refused — parked under Sync (needs attention)`,
        );
        setFlash(rejectedPhotoMessage(rejectedPhotos), 'warning');
      }

      // Send now, or queue when offline / the link is dead (clientReportId
      // dedupes server-side; photos were already uploaded, queued, or — if
      // permanently refused — durably parked under Sync). A queued submit
      // navigates away as if it succeeded — it syncs on reconnect.
      const outcome = await submitOrQueue<{
        id: string;
        jobCompleted?: boolean;
        scopeCompleted?: boolean;
      }>({
        id: clientReportId,
        url: '/api/mobile/detailing-reports',
        body: reportPayload,
        kind: 'detailing-report',
        conflictOn409: true,
        // If this queues, clear the client id once the queue actually drains
        // it (flushQueue) rather than only on a live send — otherwise a
        // background drain would leave the id stuck, and a fresh mount later
        // would dedupe a genuinely new report onto the now-drained one.
        scope: `detailing:${assignmentId}`,
      });

      if (outcome.status === 'queued') {
        router.replace(homePath);
        return;
      }
      if (outcome.status === 'conflict') {
        throw new MobileApiError('Detailing report submission conflict — please retry', 409);
      }
      const res = outcome.data;
      // Report was actually SENT (not queued) — safe to let the next visit to
      // this assignment mint a fresh client id.
      clearStableClientId(`detailing:${assignmentId}`);

      // Multi-CCR job: this submit completed only this CCR's scope; other CCRs
      // are still outstanding so the job stays open. Keep the CCR on the page
      // with a success banner instead of treating it as whole-job completion.
      // ("Sent to workshop" also leaves the job open — parked for the CCE —
      // but this CCR is finished, so that leaves like a completion.)
      if (staysOnPageAfterSubmit(res, vehicleOutcome)) {
        setScopeCompleted(true);
        setScopeSubmitted(true);
        return;
      }

      router.replace(homePath);
    } catch (err) {
      // 409 = already finished here (e.g. the report was filed on an earlier
      // visit to this page). Lock instead of offering another attempt.
      if (err instanceof MobileApiError && err.status === 409) setServerLocked(true);
      setSubmitError(
        err instanceof MobileApiError
          ? err.message
          : 'Submission failed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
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

  // ── Back button ───────────────────────────────────────────────────────────

  const backButton = <MobileBackButton onClick={() => router.back()} label="Go back" />;

  // Recovery/Breakdown jobs (CRSR refs, planner BREAKDOWN slot) share this form
  // but present as the Recovery Form — same fields, different banner. A
  // later-added scope's visit presents as a plain Detailing Form instead.
  const isRecoveryJob = isRecoveryVisit;
  const formTitle = isRecoveryJob ? 'Recovery Form' : 'Detailing Form';

  // ── Loading skeleton ──────────────────────────────────────────────────────

  if (prefillLoading) {
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader title={formTitle} leading={backButton} />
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
        title={formTitle}
        subtitle={form.vehicleNumber || undefined}
        leading={backButton}
      />

      <form
        onSubmit={submitGuarded}
        className="flex-1 overflow-y-auto pb-32"
        noValidate
      >
        <div className="mx-auto max-w-lg px-4 py-5">

          <FormNotices prefillError={prefillError} scopeSubmitted={scopeSubmitted} />

          {!notStarted && <EarlyJobDepartBar early={early} started />}

          <JobSection
            form={form}
            set={set}
            locked={fieldsLocked}
            fieldErrors={fieldErrors}
            attendedBy={attendedBy}
            locationActive={locationActive}
            locationDenied={locationDenied}
            notStarted={notStarted}
            replDecisionPending={replDecisionPending}
            workshopPairs={workshopPairs}
            onJobTypeChangeAt={setJobTypeAt}
            onAddJobTypeRow={addJobTypeRow}
            onRemoveJobTypeRow={removeJobTypeRow}
            jobTypeOptionsFor={jobTypeOptionsFor}
            canAddJobType={canAddJobType}
          />

          <VehicleSection
            form={form}
            set={set}
            fieldErrors={fieldErrors}
            locked={fieldsLocked}
            hideReplacement={replacementDecision === 'NONE'}
            rentalLabels={openCloseVisit}
            mileage={{ ...mileage.info(notStarted), required: mileageRequired && !reviewMode, onEnter: mileage.openSheet }}
          />

          <CustomerSection form={form} set={set} locked={fieldsLocked} />

          <ScheduleSection form={form} set={set} locked={fieldsLocked} />

          <ClaimAllowanceSection
            form={form}
            set={set}
            locked={fieldsLocked}
            showSrtTier={isRecoveryJob}
            overtimeError={fieldErrors.overtimeStart}
            eligibility={claimEligibility}
          />

          <AmendClaimPrompt amend={amend} />

          <VehicleExpensesSection
            rows={form.expenses}
            pickedPhotos={expensePhotos}
            onRowChange={setExpenseRow}
            onRowPhotosChange={setExpenseRowPhotos}
            onAddRow={addExpenseRow}
            onRemoveRow={removeExpenseRow}
            locked={fieldsLocked}
            busy={submitting || saving}
            errors={expenseErrors}
            userVehicle={form.vehicleNumber}
            replacementVehicle={form.replacementVehicle}
            hideReplacement={replacementDecision === 'NONE'}
          />

          <VehicleOutcomeSection
            show={vehicleOutcome.show}
            value={vehicleOutcome.value}
            onChange={(next) => set('vehicleOutcome', next)}
            locked={fieldsLocked}
            error={fieldErrors.vehicleOutcome}
            askWorkshop={vehicleOutcome.askWorkshop}
            workshopName={vehicleOutcome.workshopName}
            onWorkshopChange={(next) => set('workshopName', next)}
            workshopError={fieldErrors.workshopName}
            workshops={workshops}
            askVendor={vehicleOutcome.askVendor}
            towVendor={form.towVendor}
            onVendorChange={(next) => set('towVendor', next)}
            vendorError={fieldErrors.towVendor}
            vendors={vendors}
          />

          <NotesSection form={form} set={set} locked={fieldsLocked} rules={formRules} fieldErrors={fieldErrors} />

          <PhotosSection
            previousVisits={previousVisitGroups}
            savedPhotoUrls={currentVisitSaved}
            photos={photos}
            onPhotosChange={setPhotos}
            savedChecklist={savedChecklist}
            checklist={checklist}
            onChecklistChange={(cat, next) => setChecklist((prev) => ({ ...prev, [cat]: next }))}
            locked={photosLocked}
            submitting={submitting}
            saving={saving}
            onRemoveSaved={removeSavedPhoto}
            hasReplacement={Boolean(form.replacementVehicle)}
          />

          {/* Spacer so content isn't hidden under sticky footer */}
          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────── */}
      {reviewMode ? (
        <ReviewOnlyFooter />
      ) : (
      <SubmitFooter
        submitError={submitError}
        offlineFlash={offlineFlash}
        isCompleted={isCompleted}
        reopenStatus={reopenStatus}
        reopening={reopening}
        saving={saving}
        submitting={submitting}
        savedFlash={savedFlash}
        onReopen={handleReopen}
        onSave={handleSave}
        onSubmit={submitGuarded}
        showScopeCompleted={hasAssignedScope}
        scopeCompleting={scopeCompleting}
        scopeCompleted={scopeCompleted}
        onScopeCompleted={guardAllReadings((o) => void handleScopeCompleted(o))}
        scopeLocked={scopeLocked}
        isReadyReturn={isReadyReturn}
        // Recovery: Submit completes the job — do not wait for Ready To Return.
        anyPairOutstanding={submitLockedByOutstandingPairs(anyPairOutstanding, isRecoveryJob)}
        notStarted={notStarted}
        starting={starting}
        onStart={openStart}
        openRental={openRentalVisit}
        openClose={openCloseVisit}
        closeRental={closeRentalVisit}
        showDelivered={visitDelivered != null}
        delivering={delivering}
        delivered={visitDelivered === true}
        onDelivered={guardReplacementDelivery(() => void handleDelivered())}
        failing={failing}
        onFailed={handleFailedJob}
        showCollected={visitCollected != null}
        collecting={collecting}
        collected={visitCollected === true}
        onCollected={guardCustomer(() => void handleCollected())}
        showReturn={showReturn}
        returning={returning}
        returned={visitReturned === true}
        onReturn={guardReplacement((o) => void handleReturn(o))}
        startBlockedReason={early.blocksStart ? 'Saving Depart…' : startBlockedReason}
        // A required reading means Start is a tap (it opens the sheet), never an auto-fire.
        manualStart={manualStart || mileageRequired || early.manualStart}
        departBar={notStarted ? <EarlyJobDepartBar early={early} started={false} /> : null}
      />
      )}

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
      <DashboardCheckSheet key="collected-customer" {...customerSheet} />
    </div>
  );
}
