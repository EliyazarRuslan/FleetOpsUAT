'use client';

import { useId, useMemo, useState, FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import PhotoUploader, { type UploadedPhoto } from './PhotoUploader';

export interface ClaimJobPrefill {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  address: string | null;
  jobTime: string | null;
  jobScope: string | null;
  pickUpBy: string | null;
  timeSlotLabel: string | null;
  jobDate: string | null;
  detailId: string | null;
  jobPic: string | null;
  jobTiming: string | null;
  username: string | null;
  contactNumber: string | null;
  userEmail: string | null;
  rplVehLocation: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  remarks: string | null;
  workshopPreference: string | null;
}

interface Rates {
  per_detail?: { label: string | null; amount: number };
  major_tier_1?: { label: string | null; amount: number };
  major_tier_2?: { label: string | null; amount: number };
  major_tier_3?: { label: string | null; amount: number };
}

type MajorTier = 'TIER_1' | 'TIER_2' | 'TIER_3';
type RplLocation = 'GOING_OUT' | 'SPOTTISWOODE' | 'RAEBURN';
type Cleanliness = 'NORMAL' | 'EXCESSIVE';

interface Props {
  token: string;
  job: ClaimJobPrefill;
  ccrName?: string | null;
  onSubmitted: () => void;
}

const RPL_LOCATIONS: Array<{ value: RplLocation; label: string }> = [
  { value: 'GOING_OUT', label: 'Going Out' },
  { value: 'SPOTTISWOODE', label: 'Spottiswoode' },
  { value: 'RAEBURN', label: 'Raeburn' },
];

// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive runner claim form; sections (time, details, expenses, photos) share submit pipeline
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- 20 useStates span unrelated domains (time, expenses, photos, signature, UI); reducer would lose per-field setter ergonomics in a one-shot form
export default function ClaimForm({ token, job, ccrName, onSubmitted }: Props) {
  // TODO: refactor to useReducer (21 useState — large form, but refactor delta > 50 lines)
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [numDetails, setNumDetails] = useState<number>(0);
  const [majorTier, setMajorTier] = useState<MajorTier | null>(null);
  const [obuNumber, setObuNumber] = useState('');
  const [mileage, setMileage] = useState<string>('');

  const [vehDeclared, setVehDeclared] = useState(false);
  const [vehAmount, setVehAmount] = useState<string>('');
  const [vehRemarks, setVehRemarks] = useState('');
  const [vehPhoto, setVehPhoto] = useState<UploadedPhoto | null>(null);

  const [rplDeclared, setRplDeclared] = useState(false);
  const [rplAmount, setRplAmount] = useState<string>('');
  const [rplRemarks, setRplRemarks] = useState('');
  const [rplLocation, setRplLocation] = useState<RplLocation | ''>('');
  const [rplClean, setRplClean] = useState<Cleanliness | ''>('');
  const [rplPhoto, setRplPhoto] = useState<UploadedPhoto | null>(null);

  const [chkFront, setChkFront] = useState<UploadedPhoto | null>(null);
  const [chkBack, setChkBack] = useState<UploadedPhoto | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: rates = {} } = useQuery<Rates>({
    queryKey: ['runner-rates'],
    queryFn: async () => {
      const r = await fetch('/api/runner/rates');
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to load rates');
      }
      const j = await r.json();
      if (!j?.success) throw new Error(j?.error || 'Failed to load rates');
      return j.data as Rates;
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const perDetailRate = rates.per_detail?.amount ?? 0;
  const majorAmount = useMemo(() => {
    if (!majorTier) return 0;
    const key = majorTier === 'TIER_1' ? 'major_tier_1' : majorTier === 'TIER_2' ? 'major_tier_2' : 'major_tier_3';
    return rates[key]?.amount ?? 0;
  }, [majorTier, rates]);
  const total = useMemo(
    () => Number((numDetails * perDetailRate + majorAmount).toFixed(2)),
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when numDetails/perDetailRate/majorAmount change
    [numDetails, perDetailRate, majorAmount],
  );

  const hasReplacement = Boolean(job.replacementVehicle);

  const canSubmit = useMemo(() => {
    if (submitting) return false;
    if (!startTime || !endTime) return false;
    if (!mileage.trim()) return false;
    if (vehDeclared && !vehPhoto) return false;
    if (hasReplacement) {
      if (!rplLocation || !rplClean) return false;
      if (rplDeclared && !rplPhoto) return false;
    }
    if (!chkFront || !chkBack) return false;
    return true;
  }, [submitting, startTime, endTime, mileage, vehDeclared, vehPhoto, hasReplacement, rplLocation, rplClean, rplDeclared, rplPhoto, chkFront, chkBack]);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSubmitting(true);
    try {
      const photos = [
        vehDeclared && vehPhoto ? vehPhoto : null,
        hasReplacement && rplDeclared && rplPhoto ? rplPhoto : null,
        chkFront,
        chkBack,
      ].filter(Boolean) as UploadedPhoto[];

      const payload = {
        startTime,
        endTime,
        numDetails,
        majorClaimTier: majorTier,
        obuNumber: obuNumber.trim() || undefined,
        mileage: Number(mileage),
        vehExpenseDeclared: vehDeclared,
        vehExpenseAmount: vehDeclared ? Number(vehAmount) || undefined : undefined,
        vehExpenseRemarks: vehDeclared ? vehRemarks.trim() || undefined : undefined,
        rplExpenseDeclared: rplDeclared,
        rplExpenseAmount: rplDeclared ? Number(rplAmount) || undefined : undefined,
        rplExpenseRemarks: rplDeclared ? rplRemarks.trim() || undefined : undefined,
        rplVehLocationFinal: hasReplacement ? rplLocation || undefined : undefined,
        rplCleanliness: hasReplacement ? rplClean || undefined : undefined,
        photos: photos.map((p) => ({
          kind: p.kind,
          storageType: p.storageType,
          storagePath: p.storagePath,
          attachmentRef: p.attachmentRef,
          mimeType: p.mimeType,
          sizeBytes: p.sizeBytes,
        })),
      };

      const res = await fetch(`/api/runner/${encodeURIComponent(token)}/submit-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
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

  return (
    <form onSubmit={handleSubmit} className="mx-auto w-full max-w-xl space-y-5 px-4 pb-10 sm:px-6">
      {/* Job summary (readonly prefill) */}
      <Section title="Job details" subtitle="Auto-filled from FleetOps">
        <Grid2>
          <Field label="Date" value={job.jobDate} />
          <Field label="Detail No." value={job.detailId} />
          <Field label="Company" value={job.company} />
          <Field label="Job PIC" value={job.jobPic} />
          <Field label="Job Timing" value={job.jobTiming ?? job.timeSlotLabel} />
          <Field label="CCE Email" value={job.userEmail} />
          <Field label="CCR Name" value={ccrName} />
          <Field label="Purpose" value={job.jobScope} />
          <Field label="Customer Name" value={job.username} />
          <Field label="Customer Contact" value={job.contactNumber} />
          <Field label="Workshop" value={job.workshopPreference} />
          <Field label="Rental Location" value={job.rplVehLocation} />
          <Field label="Address" value={job.address} span={2} />
          <Field label="Job Remarks" value={job.remarks} span={2} />
        </Grid2>
      </Section>

      {/* Times + details */}
      <Section title="Trip timing & details">
        <Grid2>
          <TimeInput id="start" label="Start time *" value={startTime} onChange={setStartTime} />
          <TimeInput id="end" label="End time *" value={endTime} onChange={setEndTime} />
        </Grid2>
        <div className="mt-4">
          <label htmlFor="claim-num-details" className="label-section text-[var(--color-gb-ink-soft)]">
            No. of details <span className="ml-1 text-neutral-400">(@ ${perDetailRate.toFixed(2)} each)</span>
          </label>
          <select
            id="claim-num-details"
            value={String(numDetails)}
            onChange={(e) => setNumDetails(Number(e.target.value))}
            className="interactive mt-2 h-11 w-full rounded-md border border-neutral-200 bg-white px-3 text-base font-mono text-charcoal outline-none focus:border-[var(--color-primary)]"
          >
            {Array.from({ length: 11 }, (_, i) => i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-4">
          <span className="label-section text-[var(--color-gb-ink-soft)]">
            Additional major job claim
          </span>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {(['TIER_1', 'TIER_2', 'TIER_3'] as MajorTier[]).map((tier) => {
              const key = tier === 'TIER_1' ? 'major_tier_1' : tier === 'TIER_2' ? 'major_tier_2' : 'major_tier_3';
              const amt = rates[key]?.amount ?? 0;
              const active = majorTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setMajorTier(active ? null : tier)}
                  className={`interactive rounded-md border px-2 py-2 text-sm font-semibold ${
                    active
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-neutral-800)] ring-2 ring-[var(--color-primary)]'
                      : 'border-neutral-200 bg-white text-neutral-600'
                  }`}
                >
                  ${amt.toFixed(0)}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-2xs text-neutral-400">Tap again to clear.</p>
        </div>
        <div className="mt-4 rounded-xl border border-[var(--color-primary)]/30 bg-[var(--color-primary-50)] px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="label-section text-[var(--color-neutral-700)]">Total trip allowance</span>
            <span className="font-mono text-lg font-extrabold text-[var(--color-neutral-800)]">
              ${total.toFixed(2)}
            </span>
          </div>
        </div>
      </Section>

      {/* Vehicle claim */}
      <Section title="Vehicle claim" subtitle={`${job.vehicleNumber ?? '—'} · ${job.vehicleModel ?? '—'}`}>
        <Grid2>
          <TextInput id="obu" label="OBU number" value={obuNumber} onChange={setObuNumber} />
          <TextInput
            id="mileage"
            label="Mileage *"
            value={mileage}
            onChange={(v) => setMileage(v.replace(/\D/g, ''))}
            inputMode="numeric"
          />
        </Grid2>
        <Toggle
          label="Expense to declare"
          value={vehDeclared}
          onChange={(v) => setVehDeclared(v)}
        />
        {vehDeclared && (
          <div className="mt-3 space-y-3">
            <TextInput
              id="veh-amt"
              label="Vehicle expense (SGD)"
              value={vehAmount}
              onChange={(v) => setVehAmount(v.replace(/[^\d.]/g, ''))}
              inputMode="decimal"
            />
            <TextArea id="veh-rem" label="Claim remarks *" value={vehRemarks} onChange={setVehRemarks} rows={2} />
            <PhotoUploader
              token={token}
              kind="EXPENSE_VEH"
              label="Expense receipt *"
              required
              value={vehPhoto}
              onChange={setVehPhoto}
            />
          </div>
        )}
      </Section>

      {/* Replacement claim */}
      {hasReplacement && (
        <Section title="Replacement vehicle" subtitle={`${job.replacementVehicle} · ${job.replacementVehicleModel ?? '—'}`}>
          <Toggle
            label="Expense to declare"
            value={rplDeclared}
            onChange={(v) => setRplDeclared(v)}
          />
          {rplDeclared && (
            <div className="mt-3 space-y-3">
              <TextInput
                id="rpl-amt"
                label="Replacement expense (SGD)"
                value={rplAmount}
                onChange={(v) => setRplAmount(v.replace(/[^\d.]/g, ''))}
                inputMode="decimal"
              />
              <TextArea id="rpl-rem" label="Claim remarks" value={rplRemarks} onChange={setRplRemarks} rows={2} />
              <PhotoUploader
                token={token}
                kind="EXPENSE_RPL"
                label="Expense receipt *"
                required
                value={rplPhoto}
                onChange={setRplPhoto}
              />
            </div>
          )}
          <div className="mt-4">
            <span className="label-section text-[var(--color-gb-ink-soft)]">Replacement vehicle location *</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {RPL_LOCATIONS.map((opt) => {
                const active = rplLocation === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRplLocation(opt.value)}
                    className={`interactive rounded-md border px-2 py-2 text-[13px] font-semibold ${
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-neutral-800)] ring-2 ring-[var(--color-primary)]'
                        : 'border-neutral-200 bg-white text-neutral-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-4">
            <span className="label-section text-[var(--color-gb-ink-soft)]">Vehicle cleanliness *</span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['NORMAL', 'EXCESSIVE'] as Cleanliness[]).map((v) => {
                const active = rplClean === v;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setRplClean(v)}
                    className={`interactive rounded-md border px-2 py-2 text-[13px] font-semibold ${
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-neutral-800)] ring-2 ring-[var(--color-primary)]'
                        : 'border-neutral-200 bg-white text-neutral-600'
                    }`}
                  >
                    {v === 'NORMAL' ? 'Normal' : 'Excessive'}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>
      )}

      {/* Checklist */}
      <Section title="Vehicle checklist" subtitle="Front + back photos required">
        <div className="space-y-4">
          <PhotoUploader
            token={token}
            kind="CHECKLIST_FRONT"
            label="Front *"
            required
            value={chkFront}
            onChange={setChkFront}
          />
          <PhotoUploader
            token={token}
            kind="CHECKLIST_BACK"
            label="Back *"
            required
            value={chkBack}
            onChange={setChkBack}
          />
        </div>
      </Section>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      <Button
        type="submit"
        variant="accent"
        size="lg"
        loading={submitting}
        disabled={!canSubmit}
        className="w-full justify-center"
      >
        {submitting ? 'Submitting…' : 'Submit claim'}
      </Button>
      <p className="text-center text-2xs text-neutral-400">
        Submit is final. Manager will review + approve.
      </p>
    </form>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="label-section">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

function Field({ label, value, span }: { label: string; value: string | null | undefined; span?: number }) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-3xs font-semibold uppercase tracking-section text-neutral-400">{label}</div>
      <div className="text-sm text-[var(--color-neutral-700)]">{value || '—'}</div>
    </div>
  );
}

function TimeInput({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="label-section text-[var(--color-gb-ink-soft)]">{label}</label>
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

function TextInput({ id, label, value, onChange, inputMode }: { id: string; label: string; value: string; onChange: (v: string) => void; inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' }) {
  return (
    <div>
      <label htmlFor={id} className="label-section text-[var(--color-gb-ink-soft)]">{label}</label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="interactive mt-2 h-11 w-full rounded-md border border-neutral-200 bg-white px-3 font-mono text-base text-charcoal outline-none focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function TextArea({ id, label, value, onChange, rows }: { id: string; label: string; value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <div>
      <label htmlFor={id} className="label-section text-[var(--color-gb-ink-soft)]">{label}</label>
      <textarea
        id={id}
        rows={rows ?? 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={1000}
        className="interactive mt-2 w-full resize-y rounded-md border border-neutral-200 bg-white p-3 text-sm text-charcoal outline-none focus:border-[var(--color-primary)]"
      />
    </div>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const switchId = useId();
  return (
    <label htmlFor={switchId} className="mt-3 flex cursor-pointer items-center justify-between rounded-lg border border-neutral-200 bg-white px-4 py-3">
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
