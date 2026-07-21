'use client';

import { useId, useMemo, useState, FormEvent } from 'react';
import Button from '@/components/ui/Button';

export interface BreakdownPrefill {
  id: number;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
  summary: string | null;
  severity: string | null;
  urgency: string | null;
  towRequired: boolean | null;
  reportedAt: string | null;
  resolvedAt: string | null;
}

export interface ExistingBreakdownSubmissionSummary {
  id: number;
  approvalStatus: string;
  rejectionReason: string | null;
  submittedAt: string | null;
}

// Incident type is the *inner* enum inside the BreakdownForm — distinct from the
// outer runner-token jobType (which distinguishes DETAILING from BREAKDOWN).
type IncidentType = 'ACCIDENT' | 'BREAKDOWN';

interface Props {
  token: string;
  breakdownCase: BreakdownPrefill;
  existingSubmission?: ExistingBreakdownSubmissionSummary | null;
  onSubmitted: () => void;
}

const INCIDENT_TYPE_OPTIONS: Array<{ value: IncidentType; label: string }> = [
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'BREAKDOWN', label: 'Breakdown' },
];

// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive breakdown incident form; sections (incident/caller/workshop) share submit pipeline
export default function BreakdownForm({
  token,
  breakdownCase,
  existingSubmission,
  onSubmitted,
}: Props) {
  // NOTE: All hooks must be called unconditionally on every render path.
  // The early-return for `existingSubmission` lives AFTER all hook calls
  // so React's hook ordering invariant is preserved.

  // Incident
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- 16 useStates span unrelated domains (incident, caller, workshop, UI); reducer would lose per-field setter ergonomics
  const [activationDate, setActivationDate] = useState<string>(() => todayIsoDate());
  const [activationTime, setActivationTime] = useState<string>('');
  const [callTakenBy, setCallTakenBy] = useState<string>('');
  // Rename in state as `incidentType` to avoid confusion with outer runner jobType.
  const [incidentType, setIncidentType] = useState<IncidentType>('BREAKDOWN');
  const [location, setLocation] = useState<string>('');
  const [breakdownDetails, setBreakdownDetails] = useState<string>(
    breakdownCase.summary ?? '',
  );
  const [remarks, setRemarks] = useState<string>('');

  // Caller
  const [callerName, setCallerName] = useState<string>('');
  const [callerHp, setCallerHp] = useState<string>('');

  // Customer services
  const [needsReplacement, setNeedsReplacement] = useState<boolean>(false);

  // Workshop info (optional)
  const [workshop, setWorkshop] = useState<string>('');
  const [accidentTo, setAccidentTo] = useState<string>('');
  const [towingVendor, setTowingVendor] = useState<string>('');
  const [towPhone, setTowPhone] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const canSubmit = useMemo(() => {
    if (submitting) return false;
    if (!activationDate || !activationTime) return false;
    if (!callTakenBy.trim()) return false;
    if (!incidentType) return false;
    if (!location.trim()) return false;
    if (!breakdownDetails.trim()) return false;
    if (!remarks.trim()) return false;
    if (!callerName.trim()) return false;
    if (!callerHp.trim()) return false;
    return true;
  }, [
    submitting,
    activationDate,
    activationTime,
    callTakenBy,
    incidentType,
    location,
    breakdownDetails,
    remarks,
    callerName,
    callerHp,
  ]);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSubmitting(true);
    try {
      // NOTE: Field name mapping
      //  - UI state `incidentType` is submitted as `jobType` because that's the
      //    field name in the server-side BreakdownForm schema (mirroring the
      //    Jotform). The outer runner-token jobType is a different concept.
      const payload = {
        activationDate,
        activationTime,
        callTakenBy: callTakenBy.trim(),
        jobType: incidentType,
        location: location.trim(),
        breakdownDetails: breakdownDetails.trim(),
        remarks: remarks.trim(),
        vehicleNumber: breakdownCase.vehicleNumber ?? '',
        vehicleModel: breakdownCase.vehicleModel ?? '',
        company: breakdownCase.company ?? '',
        callerName: callerName.trim(),
        callerHp: callerHp.trim(),
        needsReplacement,
        workshop: workshop.trim() || undefined,
        accidentTo: accidentTo.trim() || undefined,
        towingVendor: towingVendor.trim() || undefined,
        towPhone: towPhone.trim() || undefined,
        // TODO: Photo upload is not yet in-spec. Follow-up pass will add the
        // PhotoUploader sections (damage photos, towing receipt, etc).
      };

      const res = await fetch(
        `/api/runner/${encodeURIComponent(token)}/submit-breakdown`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || `Submit failed (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) {
        throw new Error(json.error || `Submit failed (HTTP ${res.status})`);
      }
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed');
    } finally {
      setSubmitting(false);
    }
  }

  // If already submitted, render submitted card (submit-once rule).
  // Placed AFTER all hook calls to satisfy rules-of-hooks.
  if (existingSubmission) {
    return (
      <SubmittedBreakdownCard
        existing={existingSubmission}
        vehicleNumber={breakdownCase.vehicleNumber}
      />
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto w-full max-w-xl space-y-5 px-4 pb-28 pt-4 sm:px-6"
    >
      {/* Readonly prefill header — breakdown case snapshot */}
      <section className="crm-card overflow-hidden rounded-2xl border border-red-200 bg-white shadow-sm">
        <div className="border-b-[3px] border-[var(--color-gb-alert,#c1272d)] bg-[var(--color-charcoal,#1a1a1a)] px-5 py-4 text-white">
          <p className="font-display text-[11px] font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            Goldbell · Breakdown &amp; Recovery
          </p>
          <h2 className="font-display mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
            {breakdownCase.vehicleNumber ?? '—'}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-300">
            {breakdownCase.vehicleModel ?? '—'} · {breakdownCase.company ?? '—'}
          </p>
        </div>
        <div className="px-5 py-4">
          <Grid2>
            <Field
              label="Customer"
              value={breakdownCase.customerName ?? '—'}
            />
            <Field
              label="Severity"
              value={breakdownCase.severity ?? '—'}
            />
            <Field
              label="Urgency"
              value={breakdownCase.urgency ?? 'NORMAL'}
            />
            <Field
              label="Tow Required"
              value={breakdownCase.towRequired ? 'YES' : 'NO'}
            />
            <Field
              label="Reported"
              value={formatDateTime(breakdownCase.reportedAt)}
              span={2}
            />
            <Field
              label="Summary"
              value={breakdownCase.summary ?? '—'}
              span={2}
            />
          </Grid2>
        </div>
      </section>

      {/* Incident */}
      <Section title="Incident" subtitle="When and where did the call come in?">
        <Grid2>
          <DateInput
            id="activation-date"
            label="Activation date *"
            value={activationDate}
            onChange={setActivationDate}
          />
          <TimeInput
            id="activation-time"
            label="Activation time *"
            value={activationTime}
            onChange={setActivationTime}
          />
        </Grid2>
        <div className="mt-4">
          <TextInput
            id="call-taken-by"
            label="Call taken by *"
            value={callTakenBy}
            onChange={setCallTakenBy}
            placeholder="e.g. Rick"
          />
        </div>
        <div className="mt-4">
          <span className="label-section text-[var(--color-gb-ink-soft)]">
            Job type *
          </span>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {INCIDENT_TYPE_OPTIONS.map((opt) => {
              const active = incidentType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setIncidentType(opt.value)}
                  aria-pressed={active}
                  className={`interactive rounded-lg border px-2 py-2.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-neutral-800)] ring-2 ring-[var(--color-primary)]'
                      : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-4">
          <TextInput
            id="location"
            label="Location *"
            value={location}
            onChange={setLocation}
            placeholder="e.g. Tuas Checkpoint"
          />
        </div>
        <div className="mt-4">
          <TextArea
            id="breakdown-details"
            label="Breakdown details *"
            value={breakdownDetails}
            onChange={setBreakdownDetails}
            rows={3}
            placeholder="What happened at the scene?"
          />
        </div>
        <div className="mt-4">
          <TextArea
            id="remarks"
            label="Remarks *"
            value={remarks}
            onChange={setRemarks}
            rows={3}
            placeholder="Anything dispatch should know"
          />
        </div>
      </Section>

      {/* Caller */}
      <Section title="Caller" subtitle="Who reported the breakdown?">
        <Grid2>
          <TextInput
            id="caller-name"
            label="Caller name *"
            value={callerName}
            onChange={setCallerName}
            placeholder="e.g. John Tan"
          />
          <TextInput
            id="caller-hp"
            label="Caller HP *"
            value={callerHp}
            onChange={(v) => setCallerHp(v.replace(/[^\d+\s-]/g, ''))}
            inputMode="tel"
            placeholder="e.g. 91234567"
          />
        </Grid2>
      </Section>

      {/* Customer Services */}
      <Section
        title="Customer services"
        subtitle="Does the customer need a replacement vehicle?"
      >
        <Toggle
          label="Needs replacement vehicle"
          value={needsReplacement}
          onChange={setNeedsReplacement}
        />
      </Section>

      {/* Workshop Information (optional) */}
      <Section
        title="Workshop information"
        subtitle="Optional — fill if already confirmed"
      >
        <div className="space-y-3">
          <TextInput
            id="workshop"
            label="Workshop"
            value={workshop}
            onChange={setWorkshop}
            placeholder="e.g. DPS Pandan"
          />
          <TextInput
            id="accident-to"
            label="Accident to"
            value={accidentTo}
            onChange={setAccidentTo}
            placeholder="e.g. Front bumper"
          />
          <Grid2>
            <TextInput
              id="towing-vendor"
              label="Towing vendor"
              value={towingVendor}
              onChange={setTowingVendor}
              placeholder="e.g. Fast Tow"
            />
            <TextInput
              id="tow-phone"
              label="Tow phone"
              value={towPhone}
              onChange={(v) => setTowPhone(v.replace(/[^\d+\s-]/g, ''))}
              inputMode="tel"
              placeholder="e.g. 91234567"
            />
          </Grid2>
        </div>
      </Section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
        >
          {error}
        </div>
      )}

      {/* Sticky submit footer */}
      <div className="sticky bottom-0 left-0 right-0 -mx-4 mt-6 border-t border-[var(--color-warm-border,#e6e2d9)] bg-white/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-white/80 sm:-mx-6 sm:px-6">
        <Button
          type="submit"
          variant="accent"
          size="lg"
          loading={submitting}
          disabled={!canSubmit}
          className="w-full justify-center"
        >
          {submitting ? 'Submitting…' : 'Submit breakdown report'}
        </Button>
        <p className="mt-2 text-center text-[11px] text-neutral-400">
          Submit is final. Manager will review + approve.
        </p>
      </div>
    </form>
  );
}

/* ---------- Submitted card ---------- */

function SubmittedBreakdownCard({
  existing,
  vehicleNumber,
}: {
  existing: ExistingBreakdownSubmissionSummary;
  vehicleNumber: string | null;
}) {
  const tone =
    existing.approvalStatus === 'APPROVED'
      ? {
          bg: 'bg-emerald-50',
          border: 'border-emerald-200',
          text: 'text-emerald-700',
          label: 'Approved',
        }
      : existing.approvalStatus === 'REJECTED'
        ? {
            bg: 'bg-red-50',
            border: 'border-red-200',
            text: 'text-red-700',
            label: 'Rejected',
          }
        : {
            bg: 'bg-amber-50',
            border: 'border-amber-200',
            text: 'text-amber-700',
            label: 'Pending manager review',
          };

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-10 sm:px-6">
      <div
        className={`rounded-2xl border ${tone.border} ${tone.bg} p-6 text-center shadow-sm`}
      >
        <p className="font-display text-[11px] font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">
          Goldbell · Breakdown submitted
        </p>
        <h1
          className={`font-display mt-3 text-2xl font-extrabold tracking-tight ${tone.text}`}
        >
          {tone.label}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Vehicle{' '}
          <span className="font-mono font-semibold">
            {vehicleNumber ?? '—'}
          </span>
        </p>
        {existing.rejectionReason && (
          <p className="mt-3 rounded-md border border-red-200 bg-white px-3 py-2 text-left text-xs text-red-700">
            <span className="font-semibold">Rejected reason:</span>{' '}
            {existing.rejectionReason}
          </p>
        )}
        {existing.submittedAt && (
          <p
            className="mt-4 text-[11px] uppercase tracking-section text-neutral-400"
            suppressHydrationWarning
          >
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
            Submitted {new Date(existing.submittedAt).toLocaleString('en-GB')}
          </p>
        )}
        <p className="mt-2 text-[11px] text-neutral-400">
          Submission is final; no edits.
        </p>
      </div>
    </div>
  );
}

/* ---------- Shared presentational helpers ---------- */

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="crm-card rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="label-section">{title}</h3>
      {subtitle && (
        <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>
      )}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

function Field({
  label,
  value,
  span,
}: {
  label: string;
  value: string | null | undefined;
  span?: number;
}) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-[10px] font-semibold uppercase tracking-section text-neutral-400">
        {label}
      </div>
      <div className="text-sm text-[var(--color-neutral-700)]">
        {value || '—'}
      </div>
    </div>
  );
}

function TimeInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="label-section text-[var(--color-gb-ink-soft)]"
      >
        {label}
      </label>
      <input
        id={id}
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="interactive mt-2 h-11 w-full rounded-md border border-neutral-200 bg-white px-3 font-mono text-base text-charcoal outline-none focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function DateInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="label-section text-[var(--color-gb-ink-soft)]"
      >
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="interactive mt-2 h-11 w-full rounded-md border border-neutral-200 bg-white px-3 font-mono text-base text-charcoal outline-none focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
  inputMode,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel';
  placeholder?: string;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="label-section text-[var(--color-gb-ink-soft)]"
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="interactive mt-2 h-11 w-full rounded-md border border-neutral-200 bg-white px-3 text-base text-charcoal outline-none placeholder:text-neutral-400 focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function TextArea({
  id,
  label,
  value,
  onChange,
  rows,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="label-section text-[var(--color-gb-ink-soft)]"
      >
        {label}
      </label>
      <textarea
        id={id}
        rows={rows ?? 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={2000}
        placeholder={placeholder}
        className="interactive mt-2 w-full resize-y rounded-md border border-neutral-200 bg-white p-3 text-sm text-charcoal outline-none placeholder:text-neutral-400 focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const switchId = useId();
  return (
    <label htmlFor={switchId} className="flex cursor-pointer items-center justify-between rounded-lg border border-neutral-200 bg-white px-4 py-3">
      <span className="text-sm font-medium text-neutral-700">{label}</span>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          value ? 'bg-[var(--color-primary)]' : 'bg-neutral-300'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            value ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  );
}

/* ---------- Utils ---------- */

function todayIsoDate(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Singapore',
    }) +
    ' · ' +
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' })
  );
}
