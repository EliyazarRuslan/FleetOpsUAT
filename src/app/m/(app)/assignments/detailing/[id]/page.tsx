'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileCheckInGate from '@/components/mobile/MobileCheckInGate';
import MobilePhotoPicker, { type PickedPhoto } from '@/components/mobile/MobilePhotoPicker';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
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
 * Upload detailing photos without a report id — POST multipart to
 * /api/mobile/photos with only the `photo` field, collect public URLs.
 */
async function uploadDetailingPhotos(
  photos: PickedPhoto[],
  token: string,
): Promise<string[]> {
  const urls: string[] = [];
  for (const p of photos) {
    const form = new FormData();
    form.append('photo', p.file);
    const res = await fetch('/api/mobile/photos', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.success) {
      urls.push(json.data as string);
    }
  }
  return urls;
}

// ── Form state ───────────────────────────────────────────────────────────────

interface FormState {
  // Linkage
  detailingJobId: string;
  dispatchId: string;
  // Job
  detailNo: string;
  purposeOfDetail: string;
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
  purposeOfDetail: '',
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

  const [checkedIn, setCheckedIn] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [prefillLoading, setPrefillLoading] = useState(true);
  const [prefillError, setPrefillError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof FormState, string>>>({});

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
      const card = assignments.find(
        (a): a is DetailingCard => a.type === 'DETAILING' && a.id === assignmentId,
      );
      if (!card) {
        setPrefillError('Assignment not found in queue. You can still fill the form manually.');
        setPrefillLoading(false);
        return;
      }
      setForm((prev) => ({
        ...prev,
        detailingJobId: card.id,
        dispatchId: card.dispatchId,
        detailNo: card.detailNo ?? '',
        vehicleNumber: card.vehicleNumber ?? '',
        vehicleModel: card.vehicleModel ?? '',
        addressOfDetail: card.addressOfDetail ?? '',
        purposeOfDetail: card.purposeOfDetail ?? '',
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
      }));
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
    void prefill();
  }, [prefill]);

  // ── Field helpers ─────────────────────────────────────────────────────────

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  }

  // ── Validation ────────────────────────────────────────────────────────────

  function validate(): boolean {
    const errors: Partial<Record<keyof FormState, string>> = {};
    if (!form.vehicleNumber.trim()) errors.vehicleNumber = 'Vehicle number is required.';
    if (!form.jobPic.trim()) errors.jobPic = 'Job PIC is required.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  // ── Submit ─────────────────────────────────────────────────────────────────

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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

      await mobileApi.post('/api/mobile/detailing-reports', {
        clientReportId,
        detailingJobId: form.detailingJobId || undefined,
        dispatchId: form.dispatchId || undefined,
        detailNo: form.detailNo || undefined,
        vehicleNumber: form.vehicleNumber || undefined,
        vehicleModel: form.vehicleModel || undefined,
        addressOfDetail: form.addressOfDetail || undefined,
        purposeOfDetail: form.purposeOfDetail || undefined,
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
      });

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

  // ── Check-in gate ───────────────────────────────────────────────────────────

  if (!checkedIn) {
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
          onCheckedIn={() => setCheckedIn(true)}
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
          <div className="flex flex-col gap-4">
            <Input
              label="Detail No."
              inputSize="lg"
              value={form.detailNo}
              onChange={(e) => set('detailNo', e.target.value)}
              placeholder="e.g. D-2401"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="purposeOfDetail" className="label-th">Job Type</label>
              <select
                id="purposeOfDetail"
                value={form.purposeOfDetail}
                onChange={(e) => set('purposeOfDetail', e.target.value)}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                )}
              >
                <option value="">Select job type…</option>
                {JOB_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <Input
              label="Job PIC"
              inputSize="lg"
              value={form.jobPic}
              onChange={(e) => set('jobPic', e.target.value)}
              placeholder="Person in charge"
              error={fieldErrors.jobPic}
              required
            />

            <Input
              label="Reference"
              inputSize="lg"
              value={form.reference}
              onChange={(e) => set('reference', e.target.value)}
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
              placeholder="e.g. SGP1234A"
              error={fieldErrors.vehicleNumber}
              required
            />

            <Input
              label="Vehicle Model"
              inputSize="lg"
              value={form.vehicleModel}
              onChange={(e) => set('vehicleModel', e.target.value)}
              placeholder="e.g. Toyota Vios"
            />

            <Input
              label="Replacement Vehicle"
              inputSize="lg"
              value={form.replacementVehicle}
              onChange={(e) => set('replacementVehicle', e.target.value)}
              placeholder="e.g. SGP5678B"
            />

            <Input
              label="Replacement Model"
              inputSize="lg"
              value={form.replacementVehicleModel}
              onChange={(e) => set('replacementVehicleModel', e.target.value)}
              placeholder="e.g. Honda Jazz"
            />

            <Input
              label="OBU Number"
              inputSize="lg"
              type="number"
              inputMode="numeric"
              value={form.obuNumber}
              onChange={(e) => set('obuNumber', e.target.value)}
              placeholder="On-board unit number"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuelType" className="label-th">Fuel Type</label>
              <select
                id="fuelType"
                value={form.fuelType}
                onChange={(e) => set('fuelType', e.target.value)}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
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
              placeholder="Company name"
            />

            <Input
              label="User Name"
              inputSize="lg"
              value={form.userName}
              onChange={(e) => set('userName', e.target.value)}
              placeholder="Customer name"
            />

            <Input
              label="Contact Number"
              inputSize="lg"
              type="tel"
              inputMode="tel"
              value={form.contactNumber}
              onChange={(e) => set('contactNumber', e.target.value)}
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
            />

            <Input
              label="Start Time"
              inputSize="lg"
              type="time"
              value={form.startTime}
              onChange={(e) => set('startTime', e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="timeSlot" className="label-th">Time Slot</label>
              <select
                id="timeSlot"
                value={form.timeSlot}
                onChange={(e) => set('timeSlot', e.target.value)}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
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
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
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
                    className="flex cursor-pointer items-center gap-2 select-none"
                  >
                    <input
                      type="checkbox"
                      checked={form[key]}
                      onChange={(e) => set(key, e.target.checked)}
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
            placeholder="Any additional notes…"
          />

          {/* ── Photos ───────────────────────────────────────────── */}
          <SectionHeader title="Photos" />
          <MobilePhotoPicker
            label="Detailing Photos"
            value={photos}
            onChange={setPhotos}
            disabled={submitting}
          />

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
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          disabled={submitting}
          className="w-full"
          onClick={handleSubmit}
        >
          {submitting ? 'Submitting…' : 'Submit Detailing Report'}
        </Button>
      </div>
    </div>
  );
}
