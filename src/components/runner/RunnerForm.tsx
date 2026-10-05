'use client';

import { useMemo, useRef, useState, FormEvent } from 'react';
import Button from '@/components/ui/Button';
import ClaimForm, { type ClaimJobPrefill } from './ClaimForm';

import { brandLine } from '@/lib/tenant';
export type RunnerStatus = 'TO_START' | 'EN_ROUTE' | 'PICKED_UP' | 'DELIVERED' | 'ISSUE';

export interface RunnerJob {
  vehicleNumber: string;
  vehicleModel: string;
  company: string;
  address: string;
  jobTime: string;
  jobScope: string;
  pickUpBy: string;
  timeSlotLabel: string;
}

export type RunnerEventType = 'VIEWED' | 'VERIFIED' | 'STATUS_CHANGE' | 'PHOTO' | 'SUBMITTED';

export interface RunnerEvent {
  id?: number | string;
  eventType: RunnerEventType;
  status?: RunnerStatus | null;
  remarks?: string | null;
  photoUrl?: string | null;
  createdAt: string;
}

export interface ExistingSubmissionSummary {
  id: number;
  approvalStatus: string;
  rejectionReason: string | null;
  tripAllowanceTotal: number | null;
  submittedAt: string | null;
}

interface RunnerFormProps {
  token: string;
  job: RunnerJob;
  currentStatus: RunnerStatus | null;
  events: RunnerEvent[];
  expiresAt: string;
  claimPrefill?: ClaimJobPrefill;
  existingSubmission?: ExistingSubmissionSummary | null;
  onSubmitted: () => void;
}

const STATUS_OPTIONS: Array<{ value: RunnerStatus; label: string; description: string; tone: 'neutral' | 'info' | 'progress' | 'success' | 'danger' }> = [
  { value: 'TO_START', label: 'To Start', description: 'Not on the road yet', tone: 'neutral' },
  { value: 'EN_ROUTE', label: 'En Route', description: 'Heading to pickup', tone: 'info' },
  { value: 'PICKED_UP', label: 'Picked Up', description: 'Vehicle collected', tone: 'progress' },
  { value: 'DELIVERED', label: 'Delivered', description: 'Handover complete', tone: 'success' },
  { value: 'ISSUE', label: 'Issue', description: 'Problem — dispatch will follow up', tone: 'danger' },
];

const MAX_PHOTO_BYTES = 500 * 1024;

function formatEventTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' }) + ' · ' +
      d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Singapore' });
  } catch {
    return iso;
  }
}

function formatExpiresIn(expiresAt: string): string {
  try {
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    if (diffMs <= 0) return 'Link expired';
    const totalMinutes = Math.floor(diffMs / 60_000);
    if (totalMinutes < 60) return `Link expires in ${totalMinutes} min`;
    const hours = Math.round(totalMinutes / 60);
    return `Link expires in ${hours} hour${hours === 1 ? '' : 's'}`;
  } catch {
    return '';
  }
}

function eventLabel(evt: RunnerEvent): string {
  switch (evt.eventType) {
    case 'VIEWED':
      return 'Link opened';
    case 'VERIFIED':
      return 'PIN verified';
    case 'STATUS_CHANGE': {
      const opt = STATUS_OPTIONS.find((s) => s.value === evt.status);
      return opt ? `Status → ${opt.label}` : 'Status updated';
    }
    case 'PHOTO':
      return 'Photo uploaded';
    case 'SUBMITTED':
      return 'Update submitted';
    default:
      return evt.eventType;
  }
}

function statusToneClasses(status: RunnerStatus | null | undefined, active: boolean, tone: string): string {
  if (active) {
    return 'bg-[var(--color-primary-50)] border-[var(--color-primary)] ring-2 ring-[var(--color-primary)] text-[var(--color-neutral-800)]';
  }
  // Subtle hover/focus for inactive state — still readable.
  const toneBorder =
    tone === 'danger' ? 'hover:border-red-300' :
    tone === 'success' ? 'hover:border-emerald-300' :
    tone === 'progress' ? 'hover:border-amber-300' :
    tone === 'info' ? 'hover:border-sky-300' :
    'hover:border-neutral-300';
  return `bg-white border-neutral-200 text-[var(--color-neutral-700)] ${toneBorder}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read photo'));
    reader.readAsDataURL(file);
  });
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive runner status form; sections share form state, splitting would prop-drill 6+ values
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- 6 useStates are independent (status, remarks, photo, photoError, submitting, submitError); each has distinct update lifecycle
export default function RunnerForm({ token, job, currentStatus, events, expiresAt, claimPrefill, existingSubmission, onSubmitted }: RunnerFormProps) {
  // NOTE: All hooks must be called unconditionally. Early-returns for
  // `existingSubmission` and the DELIVERED → ClaimForm branch live AFTER
  // every hook in this function so React's hook order stays stable.

  // TODO: refactor to useReducer (6 useState — runner status form fields are related)
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft of runner status; persisted via submit, parent refetches on success
  const [status, setStatus] = useState<RunnerStatus | null>(currentStatus);
  const [remarks, setRemarks] = useState<string>('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedEvents = useMemo<RunnerEvent[]>(() => {
    return events.toSorted((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [events]);

  const expiresLabel = formatExpiresIn(expiresAt);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    setPhotoError('');
    const file = e.target.files?.[0];
    if (!file) {
      setPhotoDataUrl(null);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError(`Photo is ${(file.size / 1024).toFixed(0)} KB. Max is 500 KB — take a lower-quality shot.`);
      setPhotoDataUrl(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPhotoDataUrl(dataUrl);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not read photo';
      setPhotoError(message);
      setPhotoDataUrl(null);
    }
  }

  function clearPhoto(): void {
    setPhotoDataUrl(null);
    setPhotoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (submitting) return;
    if (!status) {
      setSubmitError('Pick a status before submitting.');
      return;
    }
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/runner/${encodeURIComponent(token)}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          remarks: remarks.trim() || undefined,
          photoUrl: photoDataUrl || undefined,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setSubmitError((errData as { error?: string })?.error || 'Could not submit update. Try again.');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!data?.success) {
        setSubmitError(data?.error || 'Could not submit update. Try again.');
        return;
      }
      setRemarks('');
      clearPhoto();
      onSubmitted();
    } catch {
      setSubmitError('Network error. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  // Conditional renders — placed AFTER all hooks to satisfy rules-of-hooks.
  // If claim already submitted → show readonly snapshot (submit-once rule).
  if (existingSubmission) {
    return (
      <SubmittedClaimCard
        existing={existingSubmission}
        vehicleNumber={job.vehicleNumber}
        expiresAt={expiresAt}
      />
    );
  }

  // If runner marked DELIVERED (server-side) and prefill available → show claim form.
  if (currentStatus === 'DELIVERED' && claimPrefill) {
    return (
      <ClaimForm
        token={token}
        job={claimPrefill}
        ccrName={null}
        onSubmitted={onSubmitted}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-6 sm:px-6 sm:py-10">
      {/* Header card — vehicle spotlight */}
      <section
        aria-labelledby="runner-vehicle-heading"
        className="relative overflow-hidden rounded-2xl border border-neutral-900/10 bg-[var(--color-neutral-800)] px-5 py-6 text-white shadow-lg sm:px-7 sm:py-8"
      >
        <div className="industrial-pattern pointer-events-none absolute inset-0 opacity-80" aria-hidden />
        <div className="relative">
          <p className="font-display text-2xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            {brandLine('Runner Task')}
          </p>
          <h2
            id="runner-vehicle-heading"
            className="font-display mt-2 text-3xl font-semibold tracking-tight sm:text-4xl"
          >
            {job.vehicleNumber}
          </h2>
          <p className="mt-1 text-sm text-neutral-300">{job.vehicleModel}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium text-white">{job.company}</span>
            <span className="text-neutral-500" aria-hidden>·</span>
            <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
              {job.timeSlotLabel}
            </span>
          </div>
        </div>
      </section>

      {/* Job details */}
      <section aria-labelledby="runner-job-heading" className="mt-6 rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
        <h3 id="runner-job-heading" className="label-section">Job details</h3>
        <dl className="mt-4 space-y-4">
          <DetailRow label="Pick-up address" value={job.address} emphasis />
          <DetailRow label="Scheduled time" value={job.jobTime} />
          <DetailRow label="Scope" value={job.jobScope} />
          <DetailRow label="Pick up by" value={job.pickUpBy} />
        </dl>
      </section>

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        {/* Status selector */}
        <section aria-labelledby="runner-status-heading" className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
          <h3 id="runner-status-heading" className="label-section">Update status</h3>
          <div
            role="radiogroup"
            aria-labelledby="runner-status-heading"
            className="mt-4 flex flex-col gap-2.5"
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setStatus(opt.value)}
                  className={`interactive flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all ${statusToneClasses(status, active, opt.tone)}`}
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="font-display text-base font-bold tracking-tight">{opt.label}</span>
                    <span className="text-xs text-neutral-500">{opt.description}</span>
                  </span>
                  <span
                    aria-hidden
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                      active ? 'border-[var(--color-primary)] bg-[var(--color-primary)]' : 'border-neutral-300 bg-white'
                    }`}
                  >
                    {active && (
                      <svg className="size-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Remarks */}
        <section aria-labelledby="runner-remarks-heading" className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
          <label htmlFor="runner-remarks" id="runner-remarks-heading" className="label-section">
            Remarks <span className="ml-1 font-normal normal-case tracking-normal text-neutral-400">optional</span>
          </label>
          <textarea
            id="runner-remarks"
            name="remarks"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Anything dispatch should know — late, blocked, damage, etc."
            className="mt-3 w-full resize-y rounded-lg border border-neutral-200 bg-white p-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:border-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
          />
          <p className="mt-1 text-right text-2xs tabular-nums text-neutral-400">{remarks.length} / 500</p>
        </section>

        {/* Photo upload */}
        <section aria-labelledby="runner-photo-heading" className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
          <h3 id="runner-photo-heading" className="label-section">
            Photo <span className="ml-1 font-normal normal-case tracking-normal text-neutral-400">optional · max 500 KB</span>
          </h3>

          {photoDataUrl ? (
            <div className="mt-4 space-y-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL preview from FileReader; not a remote asset, cannot be optimized by next/image */}
              <img
                src={photoDataUrl}
                alt="Uploaded preview"
                className="max-h-64 w-full rounded-xl border border-neutral-200 object-contain"
              />
              <button
                type="button"
                onClick={clearPhoto}
                className="interactive inline-flex h-9 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
              >
                Remove photo
              </button>
            </div>
          ) : (
            <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500 transition-colors hover:border-[var(--color-primary)] hover:bg-white">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoChange}
                className="sr-only"
              />
              <svg className="size-6 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
              </svg>
              <span className="font-medium">Take or choose a photo</span>
              <span className="text-2xs uppercase tracking-section text-neutral-400">Opens camera on mobile</span>
            </label>
          )}

          {photoError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-600">
              {photoError}
            </p>
          )}
        </section>

        {/* Submit */}
        {submitError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {submitError}
          </div>
        )}

        <Button
          type="submit"
          variant="accent"
          size="lg"
          loading={submitting}
          disabled={submitting || !status}
          className="w-full justify-center"
        >
          {submitting ? 'Submitting…' : 'Submit update'}
        </Button>
      </form>

      {/* Event history */}
      <section aria-labelledby="runner-history-heading" className="mt-8 rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
        <h3 id="runner-history-heading" className="label-section">Activity</h3>
        {sortedEvents.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No activity yet.</p>
        ) : (
          <ol className="mt-4 space-y-3">
            {sortedEvents.map((evt, idx) => (
              <li
                key={evt.id ?? `${evt.eventType}-${evt.createdAt}-${idx}`}
                className="flex items-start gap-3"
              >
                <span
                  aria-hidden
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${
                    evt.eventType === 'STATUS_CHANGE'
                      ? 'bg-[var(--color-primary)]'
                      : evt.eventType === 'SUBMITTED' || evt.eventType === 'PHOTO'
                        ? 'bg-emerald-500'
                        : 'bg-neutral-300'
                  }`}
                />
                <div className="flex-1 text-sm">
                  <p className="font-medium text-[var(--color-neutral-700)]">{eventLabel(evt)}</p>
                  {evt.remarks && <p className="mt-0.5 text-xs text-neutral-500">“{evt.remarks}”</p>}
                  <p className="mt-0.5 text-2xs uppercase tracking-section text-neutral-400">
                    {formatEventTime(evt.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {expiresLabel && (
        <p className="mt-6 text-center text-2xs uppercase tracking-section text-neutral-400">
          {expiresLabel}
        </p>
      )}
    </div>
  );
}

interface DetailRowProps {
  label: string;
  value: string;
  emphasis?: boolean;
}

function DetailRow({ label, value, emphasis }: DetailRowProps) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-2xs font-semibold uppercase tracking-section text-neutral-400">{label}</dt>
      <dd className={emphasis ? 'text-base font-medium text-[var(--color-neutral-800)] sm:text-lg' : 'text-sm text-[var(--color-neutral-700)]'}>
        {value}
      </dd>
    </div>
  );
}

function SubmittedClaimCard({
  existing,
  vehicleNumber,
  expiresAt,
}: {
  existing: ExistingSubmissionSummary;
  vehicleNumber: string;
  expiresAt: string;
}) {
  const tone =
    existing.approvalStatus === 'APPROVED'
      ? { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', label: 'Approved' }
      : existing.approvalStatus === 'REJECTED'
        ? { bg: 'bg-red-50', border: 'border-red-200', text: 'text-red-700', label: 'Rejected' }
        : { bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-700', label: 'Pending manager review' };

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-10 sm:px-6">
      <div className={`rounded-2xl border ${tone.border} ${tone.bg} p-6 text-center shadow-sm`}>
        <p className="font-display text-2xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">
          {brandLine('Claim submitted')}
        </p>
        <h1 className={`font-display mt-3 text-2xl font-extrabold tracking-tight ${tone.text}`}>
          {tone.label}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Vehicle <span className="font-mono font-semibold">{vehicleNumber}</span>
        </p>
        {existing.tripAllowanceTotal != null && (
          <p className="mt-4 font-mono text-3xl font-extrabold text-[var(--color-neutral-800)]">
            ${existing.tripAllowanceTotal.toFixed(2)}
          </p>
        )}
        {existing.rejectionReason && (
          <p className="mt-3 rounded-md border border-red-200 bg-white px-3 py-2 text-left text-xs text-red-700">
            <span className="font-semibold">Rejected reason:</span> {existing.rejectionReason}
          </p>
        )}
        {existing.submittedAt && (
          <p
            className="mt-4 text-2xs uppercase tracking-section text-neutral-400"
            suppressHydrationWarning
          >
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
            Submitted {new Date(existing.submittedAt).toLocaleString('en-GB', { timeZone: 'Asia/Singapore' })}
          </p>
        )}
        <p className="mt-2 text-2xs text-neutral-400">Submission is final; no edits.</p>
      </div>
      {expiresAt && (
        <p
          className="mt-4 text-center text-2xs uppercase tracking-section text-neutral-400"
          suppressHydrationWarning
        >
          {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
          Link expires {new Date(expiresAt).toLocaleString('en-GB', { timeZone: 'Asia/Singapore' })}
        </p>
      )}
    </div>
  );
}
