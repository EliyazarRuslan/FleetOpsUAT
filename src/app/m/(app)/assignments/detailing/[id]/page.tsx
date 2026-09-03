'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, usePathname, useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Spinner from '@/components/ui/spinner';
import { uploadOrQueuePhotos, type PickedPhoto } from '@/lib/mobile/photoUpload';
import { checklistWithoutUrl, pairsWithoutUrl, withoutUrl } from './_lib/removeSavedPhoto';
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { enqueue } from '@/lib/offline/queue';
import { todaySg } from '@/lib/sgTime';
import { OVERTIME_PAIR_MESSAGE, overtimePairIncomplete } from '@/lib/overtime';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import {
  isCloseRentalScopePair,
  isOpenCloseRentalScopePair,
  isOpenRentalScopePair,
} from '@/lib/openRental';
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { AssignmentCard, DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { JOB_TYPE_OPTIONS } from './_components/constants';
import { deriveTripAllowance, PER_DETAIL_ALLOWANCE } from './_components/tripAllowance';
import type { FormState, VehicleExpenseRow } from './_components/types';
import VehicleExpensesSection from './_components/VehicleExpensesSection';
import JobSection from './_components/JobSection';
import VehicleSection from './_components/VehicleSection';
import CustomerSection from './_components/CustomerSection';
import ScheduleSection from './_components/ScheduleSection';
import ClaimAllowanceSection from './_components/ClaimAllowanceSection';
import NotesSection from './_components/NotesSection';
import PhotosSection, { type PickedChecklist } from './_components/PhotosSection';
import {
  CHECKLIST_CATEGORIES,
  EMPTY_CHECKLIST,
  type ChecklistCategory,
  type ChecklistPhotos,
} from '@/lib/detailingChecklist';
import SubmitFooter from './_components/SubmitFooter';

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Hydrate job types from the persisted value. Existing rows store a single
 * value ("Servicing"); multi-select rows store a CSV ("Servicing,Other").
 * Always returns at least one entry so the first select row renders.
 */
function splitJobTypes(raw: string | null | undefined): string[] {
  const parts = (raw ?? '')
    .split(',')
    .flatMap((s) => {
      const t = s.trim();
      return t ? [t] : [];
    });
  return parts.length > 0 ? parts : [''];
}

/**
 * Restore a saved mid-job draft onto the form. Only known FormState keys with
 * the right runtime type are applied — anything else in the stored JSON is
 * ignored. Linkage keys are excluded so a draft can never repoint the form at
 * a different job.
 */
function hydrateDraft(draft: Record<string, unknown> | null | undefined): Partial<FormState> {
  if (!draft) return {};
  const out: Partial<FormState> = {};
  // obuNumber + fuelType are deliberately absent — they flow read-only from
  // the fleet master, never from a saved draft.
  const stringKeys: (keyof FormState)[] = [
    'detailNo', 'jobPic', 'reference', 'vehicleNumber', 'vehicleModel',
    'replacementVehicle', 'replacementVehicleModel',
    'company', 'userName', 'contactNumber', 'detailDate', 'startTime',
    'timeSlot', 'addressOfDetail', 'numberOfDetail', 'totalTripAllowance',
    'overtimeStart', 'overtimeEnd', 'overtimeReason',
    'remarks',
  ];
  for (const key of stringKeys) {
    const v = draft[key];
    if (typeof v === 'string') (out as Record<string, unknown>)[key] = v;
  }
  const boolKeys: (keyof FormState)[] = ['claim12', 'claim25', 'claim32', 'claim40'];
  for (const key of boolKeys) {
    const v = draft[key];
    if (typeof v === 'boolean') (out as Record<string, unknown>)[key] = v;
  }
  const jobTypes = draft.purposeOfDetail;
  if (Array.isArray(jobTypes) && jobTypes.every((v) => typeof v === 'string')) {
    const cleaned = (jobTypes as string[]).flatMap((s) => {
      const t = s.trim();
      return t ? [t] : [];
    });
    out.purposeOfDetail = cleaned.length > 0 ? cleaned : [''];
  }
  // Vehicle expenses are serialized as a JSON string in the draft (the save
  // schema only allows primitive values). Validate each row's shape.
  if (typeof draft.expensesJson === 'string') {
    try {
      const parsed = JSON.parse(draft.expensesJson);
      if (Array.isArray(parsed)) {
        out.expenses = parsed.flatMap((r): VehicleExpenseRow[] => {
          if (typeof r !== 'object' || r === null) return [];
          const rec = r as Record<string, unknown>;
          const billable = rec.billable === 'YES' || rec.billable === 'NO' ? rec.billable : '';
          const ccrClaim = rec.ccrClaim === 'YES' || rec.ccrClaim === 'NO' ? rec.ccrClaim : '';
          return [{
            type: typeof rec.type === 'string' ? rec.type : '',
            amount: typeof rec.amount === 'string' ? rec.amount : '',
            billable,
            ccrClaim,
            photoUrls: Array.isArray(rec.photoUrls)
              ? (rec.photoUrls as unknown[]).filter((u): u is string => typeof u === 'string')
              : [],
          }];
        });
      }
    } catch {
      // Corrupt draft JSON — start with no expense rows.
    }
  }
  return out;
}

/**
 * Upload detailing/recovery photos. Sends the job plate so SharePoint stores
 * them under FleetOps/{plate}/mobile-photos/ (not _unlinked).
 */
async function uploadDetailingPhotos(
  photos: PickedPhoto[],
  token: string,
  vehicleNumber: string,
  jobId: string,
): Promise<string[]> {
  const fields: Record<string, string> = {};
  const plate = vehicleNumber.trim().toUpperCase();
  if (plate) fields.vehicleNumber = plate;
  if (jobId.trim()) fields.jobId = jobId.trim();
  return uploadOrQueuePhotos(photos, token, fields);
}

// ── Form state ───────────────────────────────────────────────────────────────

const EMPTY_FORM: FormState = {
  detailingJobId: '',
  dispatchId: '',
  detailNo: '',
  purposeOfDetail: [''],
  jobPic: '',
  reference: '',
  vehicleNumber: '',
  vehicleModel: '',
  replacementVehicle: '',
  replacementVehicleModel: '',
  obuNumber: '',
  fuelType: '',
  company: '',
  userName: '',
  contactNumber: '',
  detailDate: todaySg(),
  startTime: '',
  timeSlot: '',
  addressOfDetail: '',
  numberOfDetail: '1',
  claim12: false,
  claim25: false,
  claim32: false,
  claim40: false,
  totalTripAllowance: String(PER_DETAIL_ALLOWANCE),
  overtimeStart: '',
  overtimeEnd: '',
  overtimeReason: '',
  expenses: [],
  remarks: '',
};

// ── Page component ────────────────────────────────────────────────────────────

/** SGT wall clock as "HH:mm" — formatter built once at module scope. */
const SG_CLOCK_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hour12: false,
});
function nowSgClock(): string {
  return SG_CLOCK_FMT.format(new Date());
}

// react-doctor-disable-next-line react-doctor/no-giant-component, react-doctor/prefer-useReducer -- every form section is already extracted to ./_components; the remaining bulk is the offline-idempotency / draft-save / photo-upload handlers (prefill, start, reopen, save, submit) and the job-type callbacks, which must stay in the parent that owns the form state; the useState pile mirrors the offline draft-save serialization shape
export default function DetailingFormPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const assignmentId = params.id;
  // This form is served on two routes: /m/assignments/detailing/[id] (Jobs
  // tab) and its /m/recoveries/job/[id] alias (Recovery tab). Leaving the
  // page must return to the tab it was opened from.
  const homePath = pathname.startsWith('/m/recoveries') ? '/m/recoveries' : '/m/assignments';
  const { user: mobileUser } = useMobileAuth();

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
  // Read once from the URL on mount — window keeps this off the
  // useSearchParams Suspense requirement.
  const [reviewMode] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('review') === '1',
  );

  // Stable client report id for idempotent retry — generated once on mount.
  const [clientReportId] = useState<string>(() => genId());

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  // Vehicle Checklist condition shots — pending picks per category, plus the
  // already-uploaded URLs restored from the job card.
  const [checklist, setChecklist] = useState<PickedChecklist>({ front: [], back: [], obu: [] });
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
  // Per-visit Start state — null when the caller has no outstanding pair
  // (legacy jobs fall back to the job-level attendedBy gate).
  const [visitStarted, setVisitStarted] = useState<boolean | null>(null);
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
  const [scopeCompleting, setScopeCompleting] = useState(false);
  const [scopeCompleted, setScopeCompleted] = useState(false);
  // Submit landed as a scope-only completion (job stays open for other CCRs).
  const [scopeSubmitted, setScopeSubmitted] = useState(false);
  // The server refused a write because this job is finished for us (409).
  // Covers what the card can't tell us — e.g. reopening a job whose report we
  // already filed on an earlier visit to the page.
  const [serverLocked, setServerLocked] = useState(false);

  // ── Per-visit photos ──────────────────────────────────────────────────────
  // Current visit = first outstanding pair assigned to me. Its photos are
  // "this visit"; every other pair with photos renders read-only as an
  // earlier-visit group (so -02 sees what -01 captured).
  const currentVisitIdx = workshopPairs.findIndex(
    (p) => p.mine && !p.completed && !p.unsuccessful,
  );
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
  // Open-Close Rental — one trip that delivers the open-rental vehicle AND
  // collects the close-rental one back. Tested FIRST: its text also satisfies
  // the single-leg checks below (see isOpenCloseRentalScopePair).
  const openCloseVisit =
    currentVisitIdx >= 0 && isOpenCloseRentalScopePair(workshopPairs[currentVisitIdx]);
  // Open Rental delivery leg — the current visit hands the vehicle to the
  // customer. Different flow: the job auto-starts when the CCR opens it (no
  // Start Job press) and the forward action is Delivered (photos mandatory).
  // The Open-Close leg shares every one of those rules.
  const openRentalVisit =
    openCloseVisit ||
    (currentVisitIdx >= 0 && isOpenRentalScopePair(workshopPairs[currentVisitIdx]));
  // Close Rental collection leg — Collected is the only action, and it
  // completes the visit (mirrors the open-rental Delivered flow).
  const closeRentalVisit =
    !openCloseVisit &&
    currentVisitIdx >= 0 &&
    isCloseRentalScopePair(workshopPairs[currentVisitIdx]);
  const [delivering, setDelivering] = useState(false);
  const [failing, setFailing] = useState(false);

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
    isCompleted ||
    scopeSubmitted ||
    serverLocked ||
    (scopeCompleted && !isReadyReturn);

  // Not started = Start Job is the pending action. Per-VISIT when the caller
  // has an outstanding workshop pair (each -01/-02 visit gets its own Start);
  // job-level attendedBy gate for legacy jobs without pairs. A READY_RETURN
  // job is exempt — the CCE flagged it past working state (Submit must stay
  // reachable even when no CCR ever pressed Start on it).
  const notStarted =
    !jobLockedForMe &&
    !isReadyReturn &&
    (visitStarted != null ? !visitStarted : !attendedBy);
  // Recovery/Breakdown lane jobs (CRSR refs, planner BREAKDOWN slot) — used
  // by the gates below and the form title further down.
  const isRecoveryLane =
    form.timeSlot === 'BREAKDOWN' || form.detailNo.toUpperCase().startsWith('CRSR');
  // Assigned SRT: a pair stamped to them, or planner Pick Up By naming them.
  // Anyone else on a recovery job is a viewer — open must not start the job.
  const meName = (mobileUser?.fullName ?? '').trim().toLowerCase();
  const assignedOnCard =
    workshopPairs.some((p) => p.mine) ||
    (Boolean(meName) && (pickUpBy ?? '').trim().toLowerCase() === meName);
  // Assigned SRT opens from "Your job" without ?review=1. Treat that as
  // holding even if the pair stamp has not landed yet — the start API
  // still 403s a viewer who deep-links without a dispatch.
  const openedToWork = isRecoveryLane && !reviewMode && !isWeekLead;
  const iHoldThisJob = assignedOnCard || openedToWork;
  const viewerOnly = isRecoveryLane && !iHoldThisJob;
  // The current visit's nature on a recovery job: the ORIGINAL scope (visit
  // seq 1) and the Ready-To-Return leg are recovery work (Recovery Form, SRT
  // tier, recovery OT). A later-added scope (seq > 1) is detailing work and
  // presents as a plain Detailing Form even though the job sits in the
  // BREAKDOWN lane.
  const currentVisitPair = currentVisitIdx >= 0 ? workshopPairs[currentVisitIdx] : null;
  const isRecoveryVisit =
    isRecoveryLane &&
    (currentVisitPair == null ||
      (currentVisitPair.seq || 1) <= 1 ||
      isReturnVehicleScope(currentVisitPair.scope));
  // Start is gated on the CCE's replacement Yes/No decision — the server
  // rejects Start (409) until replacement_decision is NEEDED/NONE. An
  // assigned replacement vehicle IS the decision (the assign flow clears
  // the decision field once a plate is picked). Recovery jobs are exempt —
  // the SRT must move immediately, replacement is decided in parallel.
  const replDecisionPending =
    notStarted &&
    !openRentalVisit &&
    !isRecoveryLane &&
    replacementDecision !== 'NEEDED' &&
    replacementDecision !== 'NONE' &&
    form.replacementVehicle.trim() === '';
  // Fields lock until Start Job is pressed (photo attachments stay allowed);
  // a finished job stays read-only throughout. Review mode locks everything.
  const fieldsLocked = jobLockedForMe || notStarted || reviewMode || viewerOnly;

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
      const assignments = await mobileApi.get<AssignmentCard[]>('/api/mobile/assignments');
      let card = assignments.find(
        (a): a is DetailingCard => a.type === 'DETAILING' && a.id === assignmentId,
      );
      if (!card) {
        // Not in the active queue — the job may already be completed.
        try {
          const completed = await mobileApi.get<AssignmentCard[]>(
            '/api/mobile/assignments?completed=1',
          );
          card = completed.find(
            (a): a is DetailingCard => a.type === 'DETAILING' && a.id === assignmentId,
          );
        } catch {
          // Completed lookup is best-effort — fall through to not-found handling.
        }
      }
      if (!card) {
        // Recovery-lane pool job: any SRT may open the form on any open
        // recovery, but only dispatched cards ride the assignments feed —
        // load the job directly instead of showing a blank form.
        try {
          card = await mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${assignmentId}`);
        } catch {
          // Not a recovery-lane job either — fall through to not-found.
        }
      }
      if (!card) {
        setPrefillError('Assignment not found in queue. You can still fill the form manually.');
        setPrefillLoading(false);
        return;
      }
      setIsCompleted(card.status === 'COMPLETED');
      setIsReadyReturn(card.status === 'READY_RETURN');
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
        company: card.company ?? '',
        remarks: card.remarks ?? '',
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
      setScopeCompleted(card.assignedScopeCompleted ?? false);
      setWorkshopPairs(card.workshopPairs ?? []);
      setReplacementDecision(card.replacementDecision ?? null);
      setVisitStarted(card.visitStarted ?? null);
      setVisitCollected(card.visitCollected ?? null);
      setVisitReturned(card.visitReturned ?? null);
      setVisitDelivered(card.visitDelivered ?? null);
    } catch (err) {
      setPrefillError(
        err instanceof MobileApiError
          ? err.message
          : 'Could not load assignment. Fill the form manually.',
      );
    } finally {
      setPrefillLoading(false);
    }
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); only assignmentId is reactive (setState/mobileApi/module helpers are stable); intentionally narrow so prefill re-runs only on id change
  }, [assignmentId]);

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

  const canAddJobType =
    form.purposeOfDetail.length < JOB_TYPE_OPTIONS.length &&
    form.purposeOfDetail.every((v) => v !== '');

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
      expenses: [...prev.expenses, { type: '', amount: '', billable: '', ccrClaim: '', photoUrls: [] }],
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

  // ── Validation ────────────────────────────────────────────────────────────

  function validate(overtimeEndOverride?: string): boolean {
    const errors: Partial<Record<keyof FormState, string>> = {};
    if (!form.vehicleNumber.trim()) errors.vehicleNumber = 'Vehicle number is required.';
    if (!form.jobPic.trim()) errors.jobPic = 'Job PIC is required.';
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

  // Start: check in (tracker events + Pick Up By) AND stamp this CCR/SRT as
  // the job's attender. Viewing a job records nothing — only Start does.
  async function doStart() {
    const res = await mobileApi.post<{
      attendedBy: string;
      detailDate?: string;
      startTime?: string;
      visitStarted?: boolean;
    }>(`/api/mobile/assignments/${assignmentId}/start`, {});
    setAttendedBy(res.attendedBy);
    // Per-visit gate: this visit is now started (no-op for legacy jobs).
    setVisitStarted((prev) => (prev == null ? prev : true));
    // Start also starts the job clock — server stamps Detail Date + Start
    // Time (SGT); mirror them into the read-only Schedule fields.
    setForm((prev) => ({
      ...prev,
      ...(res.detailDate ? { detailDate: res.detailDate } : {}),
      ...(res.startTime ? { startTime: res.startTime } : {}),
    }));
  }

  async function handleStart() {
    if (starting) return;
    setSubmitError('');
    setStarting(true);
    try {
      // Check-in first — appends the "Checked in:" tracker event and stamps
      // pick_up_by. No PIN — the account login is the identity gate.
      await mobileApi.post(`/api/mobile/assignments/${assignmentId}/check-in`, {});
      await doStart();
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
      );
    } finally {
      setStarting(false);
    }
  }

  // The job starts the moment the CCR opens it — no Start Job press. Fires
  // once per page load; on failure the footer falls back to a manual Start
  // button (submitError is set by handleStart). Held while the replacement
  // decision blocks Start (the server would 409) — the CCE's Yes/No landing
  // flips replDecisionPending and the effect fires then.
  //
  // Recovery-lane start rules:
  //  - No. 1 opens to read / assign — never auto-start (manual Start if they
  //    take the job themselves via Proceed).
  //  - Other SRTs who do not hold the job view only — never start.
  //  - The assigned SRT opening to work it auto-starts.
  const autoStartAttempted = useRef(false);
  const leadCheckPending = isRecoveryLane && srtLeadPending;
  const suppressAutoStart =
    reviewMode || viewerOnly || (isRecoveryLane && isWeekLead);
  // react-doctor-disable-next-line react-doctor/no-set-state-after-await-in-effect -- handleStart's post-await setState calls are shared with the manual Start button; the once-per-load ref guard plus handleStart's own `starting` guard make the effect fire exactly once, and a post-unmount setState is a React no-op here
  useEffect(() => {
    if (prefillLoading || !notStarted || replDecisionPending || autoStartAttempted.current) return;
    if (leadCheckPending || suppressAutoStart) return;
    autoStartAttempted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- handleStart's synchronous `starting` flag is the manual Start button's own guard; this effect is the auto-start trigger, fired once per load
    void handleStart();
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- handleStart is stable in behavior (guards on `starting`); the effect must fire exactly once when an unstarted visit finishes prefill
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillLoading, notStarted, replDecisionPending, leadCheckPending, suppressAutoStart]);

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

  // Return: the CCR handed the vehicle back on this visit (Ready-To-Return
  // leg) — stamps the pair + logs a MOBILE_RETURNED event for the CCE
  // timeline. The server rejects a return before the visit was collected.
  async function handleReturn() {
    if (returning || visitReturned) return;
    setSubmitError('');
    setReturning(true);
    try {
      await mobileApi.post(`/api/mobile/assignments/${assignmentId}/return`, {});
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
  async function handleScopeCompleted() {
    if (scopeCompleting || scopeCompleted) return;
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

      // Upload any pending photos so a mid-job save persists them too.
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token, form.vehicleNumber, assignmentId);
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

      const saveUrl = `/api/mobile/assignments/${assignmentId}/save`;

      // Offline: queue the save (photos already queued by uploadDetailingPhotos)
      // and surface a "Saved offline" confirmation instead of erroring.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueue({
          id: `${clientReportId}:save`,
          url: saveUrl,
          method: 'POST',
          kind: 'detailing-save',
          createdAt: Date.now(),
          body: savePayload,
        });
        if (photos.length > 0) setPhotos([]);
        setOfflineFlash(true);
        setTimeout(() => setOfflineFlash(false), 4000);
        return;
      }

      await mobileApi.post(saveUrl, savePayload);
      // Clear uploaded photos so re-saving doesn't duplicate uploads; show
      // them in the saved-attachments strip instead (and on the current
      // visit's pair — the server attributed them there too).
      if (photoUrls.length > 0) {
        setSavedPhotoUrls((prev) => Array.from(new Set([...prev, ...photoUrls])));
        setWorkshopPairs((prev) => {
          const idx = prev.findIndex((p) => p.mine && !p.completed && !p.unsuccessful);
          if (idx < 0) return prev;
          return prev.map((p, i) =>
            i === idx ? { ...p, photos: [...new Set([...p.photos, ...photoUrls])] } : p,
          );
        });
        setPhotos([]);
      }
      commitChecklistUploads(checklistUploaded);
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
  const recoveryOtDue =
    isRecoveryVisit && !jobLockedForMe && nowSgClock() > '17:30';
  if (recoveryOtDue && form.overtimeStart === '' && form.overtimeEnd === '') {
    setForm((prev) =>
      prev.overtimeStart === '' && prev.overtimeEnd === ''
        ? { ...prev, overtimeStart: '17:30' }
        : prev,
    );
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
    if (!validateExpenses()) {
      setSubmitError('Complete the vehicle expense rows before submitting.');
      return;
    }

    setSubmitError('');
    setSubmitting(true);

    try {
      const token = getMobileToken();

      // Upload photos before posting the report.
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token, form.vehicleNumber, assignmentId);
      }
      const checklistUploaded = token ? await uploadChecklistPhotos(token) : {};
      const hasChecklist = Object.keys(checklistUploaded).length > 0;

      // Upload per-expense receipts and build the expenses payload —
      // untouched blank rows are dropped.
      const expenseRows = token ? await uploadExpensePhotos(token) : form.expenses;
      const vehicleExpenses = expenseRows.flatMap((r) => {
        const amount = Number.parseFloat(r.amount);
        const isEmpty =
          !r.type && !r.amount.trim() && r.billable === '' && r.ccrClaim === '' &&
          r.photoUrls.length === 0;
        if (isEmpty || !r.type || !Number.isFinite(amount)) return [];
        return [{
          type: r.type,
          amount,
          billableToCustomer: r.billable === 'YES',
          ccrClaim: r.ccrClaim === 'YES',
          photoUrls: r.photoUrls,
        }];
      });

      // Build majorJobClaim CSV.
      const claimParts: string[] = [];
      if (form.claim12) claimParts.push('12');
      if (form.claim25) claimParts.push('25');
      if (form.claim32) claimParts.push('32');
      if (form.claim40) claimParts.push('40');
      const majorJobClaim = claimParts.length > 0 ? claimParts.join(',') : undefined;

      const totalTripAllowance = form.totalTripAllowance
        ? parseInt(form.totalTripAllowance, 10)
        : undefined;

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
        obuNumber: form.obuNumber || undefined,
        fuelType: form.fuelType || undefined,
        company: form.company || undefined,
        numberOfDetail: parseInt(form.numberOfDetail, 10) || 1,
        majorJobClaim,
        totalTripAllowance: Number.isFinite(totalTripAllowance) ? totalTripAllowance : undefined,
        // Overtime: the times and reason only — the server derives the hours
        // from the pair so its stored value can't drift from the times.
        overtimeStart: form.overtimeStart || undefined,
        overtimeEnd: form.overtimeEnd || autoOvertimeEnd || undefined,
        overtimeReason: form.overtimeReason.trim() || undefined,
        remarks: form.remarks || undefined,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        checklistPhotos: hasChecklist ? checklistUploaded : undefined,
        vehicleExpenses: vehicleExpenses.length > 0 ? vehicleExpenses : undefined,
      };

      // Offline: queue the report (clientReportId dedupes server-side; photos
      // already queued by uploadDetailingPhotos) and navigate away as if the
      // submit succeeded — it will sync on reconnect.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueue({
          id: clientReportId,
          url: '/api/mobile/detailing-reports',
          method: 'POST',
          kind: 'detailing-report',
          createdAt: Date.now(),
          body: reportPayload,
        });
        router.replace(homePath);
        return;
      }

      const res = await mobileApi.post<{
        id: string;
        jobCompleted?: boolean;
        scopeCompleted?: boolean;
      }>('/api/mobile/detailing-reports', reportPayload);

      // Multi-CCR job: this submit completed only this CCR's scope; other CCRs
      // are still outstanding so the job stays open. Keep the CCR on the page
      // with a success banner instead of treating it as whole-job completion.
      if (res?.jobCompleted === false) {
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
        onSubmit={handleSubmit}
        className="flex-1 overflow-y-auto pb-32"
        noValidate
      >
        <div className="mx-auto max-w-lg px-4 py-5">

          {/* Prefill notice */}
          {prefillError && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {prefillError}
            </div>
          )}

          {/* Scope-only submit — this CCR is done, job stays open for others. */}
          {scopeSubmitted && (
            <div
              role="status"
              className="chip-success mb-4 rounded-lg px-4 py-3 text-sm font-medium"
            >
              Your job scope is completed. The job stays open for the other assigned CCRs.
            </div>
          )}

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
            fieldErrors={fieldErrors}
            hideReplacement={replacementDecision === 'NONE'}
            rentalLabels={openCloseVisit}
          />

          <CustomerSection form={form} set={set} locked={fieldsLocked} />

          <ScheduleSection form={form} set={set} locked={fieldsLocked} />

          <ClaimAllowanceSection
            form={form}
            set={set}
            locked={fieldsLocked}
            showSrtTier={isRecoveryJob}
            overtimeError={fieldErrors.overtimeStart}
          />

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
          />

          <NotesSection form={form} set={set} locked={fieldsLocked} />

          <PhotosSection
            previousVisits={previousVisitGroups}
            savedPhotoUrls={currentVisitSaved}
            photos={photos}
            onPhotosChange={setPhotos}
            savedChecklist={savedChecklist}
            checklist={checklist}
            onChecklistChange={(cat, next) => setChecklist((prev) => ({ ...prev, [cat]: next }))}
            locked={jobLockedForMe || reviewMode}
            submitting={submitting}
            saving={saving}
            onRemoveSaved={removeSavedPhoto}
          />

          {/* Spacer so content isn't hidden under sticky footer */}
          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────── */}
      {reviewMode ? (
        // Review only — no Save / Start Job. The lead reads the job and calls
        // the customer from the tappable contact number; work starts from the
        // job card's Proceeding (or after assigning it).
        <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
          <output className="chip-info flex min-h-[48px] w-full items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-medium">
            Review only — nothing starts. Tap the contact number to call the customer.
          </output>
        </div>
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
        onSubmit={handleSubmit}
        showScopeCompleted={hasAssignedScope}
        scopeCompleting={scopeCompleting}
        scopeCompleted={scopeCompleted}
        onScopeCompleted={handleScopeCompleted}
        scopeLocked={jobLockedForMe && !isCompleted}
        isReadyReturn={isReadyReturn}
        anyPairOutstanding={anyPairOutstanding}
        notStarted={notStarted}
        starting={starting}
        onStart={handleStart}
        openRental={openRentalVisit}
        openClose={openCloseVisit}
        closeRental={closeRentalVisit}
        showDelivered={visitDelivered != null}
        delivering={delivering}
        delivered={visitDelivered === true}
        onDelivered={handleDelivered}
        failing={failing}
        onFailed={handleFailedJob}
        showCollected={visitCollected != null}
        collecting={collecting}
        collected={visitCollected === true}
        onCollected={handleCollected}
        // Return belongs to the Ready-To-Return leg only, and needs a visit of
        // the caller's to stamp (null = no outstanding pair on this job).
        showReturn={isReadyReturn && visitReturned != null}
        returning={returning}
        returned={visitReturned === true}
        onReturn={handleReturn}
        startBlockedReason={
          replDecisionPending
            ? 'Waiting for the CCE to decide Replacement Yes/No'
            : null
        }
        // Manual Start only for the holder who did not auto-start (No. 1
        // after Proceed). Viewers must not see Start.
        manualStart={
          !reviewMode &&
          !viewerOnly &&
          (leadCheckPending || (isRecoveryLane && isWeekLead))
        }
      />
      )}
    </div>
  );
}
