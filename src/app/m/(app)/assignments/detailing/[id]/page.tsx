'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileCheckInGate from '@/components/mobile/MobileCheckInGate';
import MobilePhotoPicker, {
  uploadOrQueuePhotos,
  type PickedPhoto,
} from '@/components/mobile/MobilePhotoPicker';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';
import { cn } from '@/lib/utils';

// ── Constants ────────────────────────────────────────────────────────────────

const JOB_TYPE_OPTIONS = [
  { label: 'Open Rental', value: 'Open Rental' },
  { label: 'Replacement', value: 'Replacement' },
  { label: 'Long Term Rental', value: 'Long Term Rental' },
  { label: 'Servicing', value: 'Servicing' },
  { label: 'Detail Only', value: 'Detail Only' },
  { label: 'Other', value: 'Other' },
];

const FUEL_TYPE_OPTIONS = [
  { label: 'Petrol', value: 'PETROL' },
  { label: 'Diesel', value: 'DIESEL' },
  { label: 'Petrol Hybrid', value: 'PETROL_HYBRID' },
  { label: 'Diesel Hybrid', value: 'DIESEL_HYBRID' },
  { label: 'Electric', value: 'ELECTRIC' },
  { label: 'Other', value: 'OTHER' },
];

const TIME_SLOT_OPTIONS = [
  { label: '0930', value: '0930' },
  { label: '1130', value: '1130' },
  { label: '1330', value: '1330' },
  { label: 'Returns', value: 'RETURNS' },
  { label: 'Waitlist', value: 'WAITLIST' },
];

const NUM_DETAIL_OPTIONS = Array.from({ length: 20 }, (_, i) => ({
  label: String(i + 1),
  value: String(i + 1),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Hydrate job types from the persisted value. Existing rows store a single
 * value ("Servicing"); multi-select rows store a CSV ("Servicing,Other").
 * Always returns at least one entry so the first select row renders.
 */
function splitJobTypes(raw: string | null | undefined): string[] {
  const parts = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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
  const stringKeys: (keyof FormState)[] = [
    'detailNo', 'jobPic', 'reference', 'vehicleNumber', 'vehicleModel',
    'replacementVehicle', 'replacementVehicleModel', 'obuNumber', 'fuelType',
    'company', 'userName', 'contactNumber', 'detailDate', 'startTime',
    'timeSlot', 'addressOfDetail', 'numberOfDetail', 'totalTripAllowance',
    'remarks',
  ];
  for (const key of stringKeys) {
    const v = draft[key];
    if (typeof v === 'string') (out as Record<string, unknown>)[key] = v;
  }
  const boolKeys: (keyof FormState)[] = ['claim12', 'claim25', 'claim40'];
  for (const key of boolKeys) {
    const v = draft[key];
    if (typeof v === 'boolean') (out as Record<string, unknown>)[key] = v;
  }
  const jobTypes = draft.purposeOfDetail;
  if (Array.isArray(jobTypes) && jobTypes.every((v) => typeof v === 'string')) {
    const cleaned = (jobTypes as string[]).map((s) => s.trim()).filter(Boolean);
    out.purposeOfDetail = cleaned.length > 0 ? cleaned : [''];
  }
  return out;
}

/**
 * Upload detailing photos without a report id — POST multipart to
 * /api/mobile/photos with only the `photo` field, collect public URLs.
 *
 * Offline-tolerant: when offline (or on a mid-flight network error) photos are
 * queued and replayed on reconnect instead of being lost — see
 * {@link uploadOrQueuePhotos}. Returns only the URLs uploaded online this call.
 */
async function uploadDetailingPhotos(
  photos: PickedPhoto[],
  token: string,
): Promise<string[]> {
  return uploadOrQueuePhotos(photos, token);
}

// ── Form state ───────────────────────────────────────────────────────────────

interface FormState {
  // Linkage
  detailingJobId: string;
  dispatchId: string;
  // Job
  detailNo: string;
  /** Job types — one entry per select row; persisted as a CSV string. */
  purposeOfDetail: string[];
  jobPic: string;
  reference: string;
  // Vehicle
  vehicleNumber: string;
  vehicleModel: string;
  replacementVehicle: string;
  replacementVehicleModel: string;
  obuNumber: string;
  fuelType: string;
  // Customer
  company: string;
  userName: string;
  contactNumber: string;
  // Schedule
  detailDate: string;
  startTime: string;
  timeSlot: string;
  addressOfDetail: string;
  // Claim / Allowance
  numberOfDetail: string;
  claim12: boolean;
  claim25: boolean;
  claim40: boolean;
  totalTripAllowance: string;
  // Notes
  remarks: string;
}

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
  detailDate: todayIso(),
  startTime: '',
  timeSlot: '',
  addressOfDetail: '',
  numberOfDetail: '1',
  claim12: false,
  claim25: false,
  claim40: false,
  totalTripAllowance: '',
  remarks: '',
};

// ── Section header ────────────────────────────────────────────────────────────

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mb-3 mt-6 first:mt-0">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
        {title}
      </p>
      <div className="mt-1 h-px bg-[var(--color-warm-border)]" />
    </div>
  );
}

// ── Page component ────────────────────────────────────────────────────────────

export default function DetailingFormPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const assignmentId = params.id;

  // Stable client report id for idempotent retry — generated once on mount.
  const [clientReportId] = useState<string>(() => genId());

  const [showPinGate, setShowPinGate] = useState(false);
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
  const [starting, setStarting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  // Completed jobs render read-only — no check-in gate, no Save/Submit.
  const [isCompleted, setIsCompleted] = useState(false);
  const [reopenStatus, setReopenStatus] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);

  // Passive location sharing while the job is actively being worked
  // (loaded, not completed, and Start pressed → attendedBy set).
  const { active: locationActive, denied: locationDenied } = useLocationStream({
    enabled: !prefillLoading && !isCompleted && Boolean(attendedBy),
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
        setPrefillError('Assignment not found in queue. You can still fill the form manually.');
        setPrefillLoading(false);
        return;
      }
      setIsCompleted(card.status === 'COMPLETED');
      setReopenStatus(card.reopenStatus ?? null);
      const detailNo = card.detailNo ?? card.jobRef ?? '';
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
        detailDate: card.detailDate ? card.detailDate.slice(0, 10) : todayIso(),
        // A saved mid-job draft restores the exact form state — it wins over
        // the job-card values for every field it carries.
        ...hydrateDraft(card.draft),
        // Detail No. is the CRSVC running number from the dispatch/job ref.
        // Keep it stable even if an older draft had a blank manual value.
        detailNo,
      }));
      setSavedPhotoUrls(card.photoUrls ?? []);
      setAttendedBy(card.attendedBy ?? null);
    } catch (err) {
      setPrefillError(
        err instanceof MobileApiError
          ? err.message
          : 'Could not load assignment. Fill the form manually.',
      );
    } finally {
      setPrefillLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async prefill sets state on completion; pre-existing pattern, flagged after react-hooks plugin bump
    void prefill();
  }, [prefill]);

  // ── Field helpers ─────────────────────────────────────────────────────────

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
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

  // ── Validation ────────────────────────────────────────────────────────────

  function validate(): boolean {
    const errors: Partial<Record<keyof FormState, string>> = {};
    if (!form.vehicleNumber.trim()) errors.vehicleNumber = 'Vehicle number is required.';
    if (!form.jobPic.trim()) errors.jobPic = 'Job PIC is required.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  // ── Submit ─────────────────────────────────────────────────────────────────

  // Start: check in (tracker events + Pick Up By) AND stamp this CCR/SRT as
  // the job's attender. Viewing a job records nothing — only Start does.
  async function doStart() {
    const res = await mobileApi.post<{ attendedBy: string }>(
      `/api/mobile/assignments/${assignmentId}/start`,
      {},
    );
    setAttendedBy(res.attendedBy);
  }

  async function handleStart() {
    if (starting) return;
    setSubmitError('');
    setStarting(true);
    try {
      // Check-in first — appends the "Checked in:" tracker events and stamps
      // pick_up_by. Unverified accounts get the one-time PIN gate.
      await mobileApi.post(`/api/mobile/assignments/${assignmentId}/check-in`, {});
      await doStart();
    } catch (err) {
      if (err instanceof MobileApiError && err.message === 'PIN required') {
        setShowPinGate(true);
      } else {
        setSubmitError(
          err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
        );
      }
    } finally {
      setStarting(false);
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

  // Mid-job save: jobs that can't be completed today — persist the remarks
  // back to fc_detailing_jobs so the Command Center planner reflects them.
  async function handleSave() {
    if (isCompleted || saving || submitting) return;
    setSubmitError('');
    setSaving(true);
    try {
      const token = getMobileToken();

      // Upload any pending photos so a mid-job save persists them too.
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token);
      }

      // Sync planner-visible fields to their job columns + persist the FULL
      // form state as a draft so reopening the job restores everything.
      const purposeOfDetailCsv = Array.from(
        new Set(form.purposeOfDetail.map((v) => v.trim()).filter(Boolean)),
      ).join(',');
      // Exclude linkage ids from the draft — they must come from the card.
      const draftFields: Record<string, unknown> = { ...form };
      delete draftFields.detailingJobId;
      delete draftFields.dispatchId;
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
      // them in the saved-attachments strip instead.
      if (photoUrls.length > 0) {
        setSavedPhotoUrls((prev) => Array.from(new Set([...prev, ...photoUrls])));
        setPhotos([]);
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Save failed. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isCompleted) return;
    if (submitting) return;
    if (!validate()) return;

    setSubmitError('');
    setSubmitting(true);

    try {
      const token = getMobileToken();

      // Upload photos before posting the report.
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadDetailingPhotos(photos, token);
      }

      // Build majorJobClaim CSV.
      const claimParts: string[] = [];
      if (form.claim12) claimParts.push('12');
      if (form.claim25) claimParts.push('25');
      if (form.claim40) claimParts.push('40');
      const majorJobClaim = claimParts.length > 0 ? claimParts.join(',') : undefined;

      const totalTripAllowance = form.totalTripAllowance
        ? parseInt(form.totalTripAllowance, 10)
        : undefined;

      // Persist multi-select job types as a CSV string ("Servicing,Other") —
      // backward compatible with single-value rows.
      const purposeOfDetail = Array.from(
        new Set(form.purposeOfDetail.map((v) => v.trim()).filter(Boolean)),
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
        remarks: form.remarks || undefined,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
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
        router.replace('/m/assignments');
        return;
      }

      await mobileApi.post('/api/mobile/detailing-reports', reportPayload);

      router.replace('/m/assignments');
    } catch (err) {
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

  const backButton = (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Go back"
      className="flex size-9 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-[var(--color-primary-50)] hover:text-[var(--color-primary-dark)]"
    >
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );

  // ── Loading skeleton ──────────────────────────────────────────────────────

  if (prefillLoading) {
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader title="Detailing Form" leading={backButton} />
        <div className="flex flex-1 items-center justify-center py-20">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  // ── One-time PIN gate — only when Start is pressed by an unverified
  // account. Plain viewing never checks in / never touches the tracker.

  if (showPinGate) {
    return (
      <div className="flex flex-1 flex-col">
        <MobileHeader
          title="Detailing Form"
          subtitle={form.vehicleNumber || undefined}
          leading={backButton}
        />
        <MobileCheckInGate
          jobId={assignmentId}
          jobLabel={form.vehicleNumber || undefined}
          onCheckedIn={() => {
            setShowPinGate(false);
            void doStart().catch((err) =>
              setSubmitError(
                err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
              ),
            );
          }}
        />
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Detailing Form"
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

          {/* ── Job ──────────────────────────────────────────────── */}
          <SectionHeader title="Job" />
          {(attendedBy || !isCompleted) && (
            <div className="mb-4">
              {attendedBy ? (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2.5">
                  <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
                  <p className="text-sm font-medium text-emerald-800">
                    Attended by {attendedBy}
                  </p>
                  {locationActive ? (
                    <span className="ml-auto flex items-center gap-1.5 text-xs text-emerald-700">
                      <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
                      Location sharing
                    </span>
                  ) : locationDenied ? (
                    <span className="ml-auto text-xs text-amber-700">Location blocked — allow in browser</span>
                  ) : (
                    <span className="ml-auto text-xs text-neutral-400">Locating…</span>
                  )}
                </div>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  loading={starting}
                  disabled={starting || submitting || saving}
                  className="w-full"
                  onClick={handleStart}
                >
                  {starting ? 'Starting…' : 'Start'}
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-col gap-4">
            <Input
              label="Detail No."
              inputSize="lg"
              value={form.detailNo}
              onChange={(e) => set('detailNo', e.target.value)}
              readOnly
              placeholder="CRSVC00019"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="purposeOfDetail-0" className="label-th">Job Type</label>
              {form.purposeOfDetail.map((value, index) => (
                <div key={index} className="flex items-center gap-2">
                  <select
                    id={`purposeOfDetail-${index}`}
                    aria-label={index === 0 ? undefined : `Job type ${index + 1}`}
                    value={value}
                    onChange={(e) => setJobTypeAt(index, e.target.value)}
                    disabled={isCompleted}
                    className={cn(
                      'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                      'appearance-none transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                      isCompleted && 'bg-neutral-50 text-neutral-600',
                    )}
                  >
                    <option value="">Select job type…</option>
                    {jobTypeOptionsFor(index).map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  {index > 0 && !isCompleted && (
                    <button
                      type="button"
                      onClick={() => removeJobTypeRow(index)}
                      aria-label={`Remove job type ${index + 1}`}
                      className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-lg border border-neutral-200',
                        'text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-600',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                      )}
                    >
                      <svg
                        className="size-5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M20 12H4" />
                      </svg>
                    </button>
                  )}
                </div>
              ))}
              {canAddJobType && !isCompleted && (
                <button
                  type="button"
                  onClick={addJobTypeRow}
                  className={cn(
                    'flex items-center gap-1.5 self-start py-1 text-sm font-medium',
                    'text-[var(--color-primary-dark)] transition-colors hover:text-[var(--color-primary)]',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 rounded',
                  )}
                >
                  <svg
                    className="size-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                  Add job type
                </button>
              )}
            </div>

            <Input
              label="Job PIC"
              inputSize="lg"
              value={form.jobPic}
              onChange={(e) => set('jobPic', e.target.value)}
              readOnly={isCompleted}
              placeholder="Person in charge"
              error={fieldErrors.jobPic}
              required
            />

            <Input
              label="Reference"
              inputSize="lg"
              value={form.reference}
              onChange={(e) => set('reference', e.target.value)}
              readOnly={isCompleted}
              placeholder="e.g. WO-12345"
            />
          </div>

          {/* ── Vehicle ──────────────────────────────────────────── */}
          <SectionHeader title="Vehicle" />
          <div className="flex flex-col gap-4">
            <Input
              label="Vehicle No."
              inputSize="lg"
              value={form.vehicleNumber}
              onChange={(e) => set('vehicleNumber', e.target.value)}
              readOnly={isCompleted}
              placeholder="e.g. SGP1234A"
              error={fieldErrors.vehicleNumber}
              required
            />

            <Input
              label="Vehicle Model"
              inputSize="lg"
              value={form.vehicleModel}
              onChange={(e) => set('vehicleModel', e.target.value)}
              readOnly={isCompleted}
              placeholder="e.g. Toyota Vios"
            />

            <Input
              label="Replacement Vehicle"
              inputSize="lg"
              value={form.replacementVehicle}
              onChange={(e) => set('replacementVehicle', e.target.value)}
              readOnly={isCompleted}
              placeholder="e.g. SGP5678B"
            />

            <Input
              label="Replacement Model"
              inputSize="lg"
              value={form.replacementVehicleModel}
              onChange={(e) => set('replacementVehicleModel', e.target.value)}
              readOnly={isCompleted}
              placeholder="e.g. Honda Jazz"
            />

            <Input
              label="OBU Number"
              inputSize="lg"
              type="number"
              inputMode="numeric"
              value={form.obuNumber}
              onChange={(e) => set('obuNumber', e.target.value)}
              readOnly={isCompleted}
              placeholder="On-board unit number"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuelType" className="label-th">Fuel Type</label>
              <select
                id="fuelType"
                value={form.fuelType}
                onChange={(e) => set('fuelType', e.target.value)}
                disabled={isCompleted}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                  isCompleted && 'bg-neutral-50 text-neutral-600',
                )}
              >
                <option value="">Select fuel type…</option>
                {FUEL_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* ── Customer ─────────────────────────────────────────── */}
          <SectionHeader title="Customer" />
          <div className="flex flex-col gap-4">
            <Input
              label="Company"
              inputSize="lg"
              value={form.company}
              onChange={(e) => set('company', e.target.value)}
              readOnly={isCompleted}
              placeholder="Company name"
            />

            <Input
              label="Customer Name"
              inputSize="lg"
              value={form.userName}
              readOnly
              placeholder="Customer name"
            />

            <Input
              label="Contact Number"
              inputSize="lg"
              type="tel"
              inputMode="tel"
              value={form.contactNumber}
              readOnly
              placeholder="+65 9XXX XXXX"
            />
          </div>

          {/* ── Schedule ─────────────────────────────────────────── */}
          <SectionHeader title="Schedule" />
          <div className="flex flex-col gap-4">
            <Input
              label="Detail Date"
              inputSize="lg"
              type="date"
              value={form.detailDate}
              onChange={(e) => set('detailDate', e.target.value)}
              readOnly={isCompleted}
              disabled={isCompleted}
            />

            <Input
              label="Start Time"
              inputSize="lg"
              type="time"
              value={form.startTime}
              onChange={(e) => set('startTime', e.target.value)}
              readOnly={isCompleted}
              disabled={isCompleted}
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="timeSlot" className="label-th">Time Slot</label>
              <select
                id="timeSlot"
                value={form.timeSlot}
                onChange={(e) => set('timeSlot', e.target.value)}
                disabled={isCompleted}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                  isCompleted && 'bg-neutral-50 text-neutral-600',
                )}
              >
                <option value="">Select time slot…</option>
                {TIME_SLOT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <Input
              label="Address of Detail"
              inputSize="lg"
              value={form.addressOfDetail}
              onChange={(e) => set('addressOfDetail', e.target.value)}
              readOnly={isCompleted}
              placeholder="Detailing location"
            />
          </div>

          {/* ── Claim / Allowance ─────────────────────────────────── */}
          <SectionHeader title="Claim / Allowance" />
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="numberOfDetail" className="label-th">No. of Detail ($2)</label>
              <select
                id="numberOfDetail"
                value={form.numberOfDetail}
                onChange={(e) => set('numberOfDetail', e.target.value)}
                disabled={isCompleted}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                  isCompleted && 'bg-neutral-50 text-neutral-600',
                )}
              >
                {NUM_DETAIL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            {/* Major Job Claim checkboxes */}
            <div>
              <p className="label-th mb-2">Additional Major Job Claim</p>
              <div className="flex gap-6">
                {[
                  { key: 'claim12' as const, label: '$12' },
                  { key: 'claim25' as const, label: '$25' },
                  { key: 'claim40' as const, label: '$40' },
                ].map(({ key, label }) => (
                  <label
                    key={key}
                    className={cn(
                      'flex items-center gap-2 select-none',
                      isCompleted ? 'cursor-default' : 'cursor-pointer',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={form[key]}
                      onChange={(e) => set(key, e.target.checked)}
                      disabled={isCompleted}
                      className={cn(
                        'size-5 rounded border-neutral-300 text-[var(--color-primary)]',
                        'focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-1',
                      )}
                    />
                    <span className="text-sm font-medium text-neutral-700">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <Input
              label="Total Trip Allowance"
              inputSize="lg"
              type="number"
              inputMode="numeric"
              min="0"
              value={form.totalTripAllowance}
              onChange={(e) => set('totalTripAllowance', e.target.value.replace(/[^0-9]/g, ''))}
              readOnly={isCompleted}
              placeholder="e.g. 50"
            />
          </div>

          {/* ── Notes ────────────────────────────────────────────── */}
          <SectionHeader title="Notes" />
          <Textarea
            label="Remarks"
            rows={4}
            value={form.remarks}
            onChange={(e) => set('remarks', e.target.value)}
            readOnly={isCompleted}
            placeholder="Any additional notes…"
          />

          {/* ── Photos ───────────────────────────────────────────── */}
          <SectionHeader title="Photos" />
          {savedPhotoUrls.length > 0 && (
            <div className="mb-3">
              <p className="mb-1.5 text-xs font-medium text-neutral-500">
                Saved photos · {savedPhotoUrls.length}
              </p>
              <div className="flex flex-wrap gap-2">
                {savedPhotoUrls.map((url, i) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="block size-16 overflow-hidden rounded-lg border border-neutral-200"
                    aria-label={`Open saved photo ${i + 1}`}
                  >
                    {/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo; fixed-size thumbnail */}
                    <img src={url} alt={`Saved attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
            </div>
          )}
          {!isCompleted && (
            <MobilePhotoPicker
              label="Detailing Photos"
              value={photos}
              onChange={setPhotos}
              disabled={submitting || saving}
            />
          )}
          {isCompleted && savedPhotoUrls.length === 0 && (
            <p className="text-sm text-neutral-500">No photos attached.</p>
          )}

          {/* Spacer so content isn't hidden under sticky footer */}
          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────── */}
      <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
        {submitError && (
          <p role="alert" className="mb-2 text-center text-sm font-medium text-red-600">
            {submitError}
          </p>
        )}
        {offlineFlash && (
          <p role="status" className="mb-2 text-center text-sm font-medium text-amber-700">
            Saved offline — will sync when back online.
          </p>
        )}
        {isCompleted ? (
          reopenStatus === 'PENDING' ? (
            // Amber banner — reopen request awaiting approval (matches the
            // warning Button tokens, kept readable at full opacity).
            <output
              className="flex h-12 min-h-[48px] w-full items-center justify-center rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-sm font-semibold uppercase tracking-[0.06em] text-[#92400E]"
            >
              Pending Approval
            </output>
          ) : (
            <Button
              type="button"
              size="lg"
              loading={reopening}
              disabled={reopening}
              className="w-full font-semibold uppercase tracking-[0.06em]"
              onClick={handleReopen}
            >
              {reopening ? 'Requesting…' : 'Reopen Job'}
            </Button>
          )
        ) : (
          <div className="flex gap-2">
            <Button
              type="button"
              size="lg"
              variant="secondary"
              loading={saving}
              disabled={saving || submitting}
              className="flex-1"
              onClick={handleSave}
            >
              {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
            </Button>
            <Button
              type="submit"
              size="lg"
              loading={submitting}
              disabled={submitting || saving}
              className="flex-[2]"
              onClick={handleSubmit}
            >
              {submitting ? 'Submitting…' : 'Submit Detailing Report'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
