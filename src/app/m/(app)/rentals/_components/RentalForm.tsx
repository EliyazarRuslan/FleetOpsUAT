'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobilePhotoPicker, { type PickedPhoto } from '@/components/mobile/MobilePhotoPicker';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { cn } from '@/lib/utils';

// ── Constants ────────────────────────────────────────────────────────────────

const FUEL_LEVEL_OPTIONS = [
  { label: 'Full', value: 'FULL' },
  { label: '3/4', value: '3/4' },
  { label: '1/2', value: '1/2' },
  { label: '1/4', value: '1/4' },
  { label: 'Empty', value: 'EMPTY' },
];

const CHECKLIST_ITEMS = [
  { key: 'tyres' as const, label: 'Tyres' },
  { key: 'body' as const, label: 'Body / paint' },
  { key: 'interior' as const, label: 'Interior' },
  { key: 'fuelCap' as const, label: 'Fuel cap' },
  { key: 'spare' as const, label: 'Spare tyre' },
  { key: 'docs' as const, label: 'Documents' },
];

type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]['key'];

interface ChecklistState {
  tyres: boolean;
  body: boolean;
  interior: boolean;
  fuelCap: boolean;
  spare: boolean;
  docs: boolean;
}

const EMPTY_CHECKLIST: ChecklistState = {
  tyres: false,
  body: false,
  interior: false,
  fuelCap: false,
  spare: false,
  docs: false,
};

// ── Photo upload (no report id — generic /uploads/ endpoint) ───────────────────

async function uploadRentalPhotos(photos: PickedPhoto[], token: string): Promise<string[]> {
  const results = await Promise.all(
    photos.map(async (p) => {
      const form = new FormData();
      form.append('photo', p.file);
      const res = await fetch('/api/mobile/photos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      return json?.success ? (json.data as string) : null;
    }),
  );
  return results.filter((u): u is string => u !== null);
}

// ── Section header (matches detailing form) ────────────────────────────────────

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

// ── Props ──────────────────────────────────────────────────────────────────────

interface RentalFormProps {
  mode: 'check-out' | 'check-in';
}

const MODE_COPY = {
  'check-out': {
    title: 'Check Out',
    subtitle: 'Vehicle handed to customer',
    endpoint: '/api/mobile/rentals/check-out',
    submitLabel: 'Confirm Check Out',
    submittingLabel: 'Recording…',
  },
  'check-in': {
    title: 'Check In',
    subtitle: 'Vehicle returned by customer',
    endpoint: '/api/mobile/rentals/check-in',
    submitLabel: 'Confirm Check In',
    submittingLabel: 'Recording…',
  },
} as const;

// ── Component ───────────────────────────────────────────────────────────────────

export default function RentalForm({ mode }: RentalFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const copy = MODE_COPY[mode];

  const presetVehicle = searchParams.get('vehicle')?.trim().toUpperCase() ?? '';
  const presetDetailNo = searchParams.get('detailNo')?.trim() ?? '';
  const presetJobId = searchParams.get('jobId')?.trim() ?? '';

  const [vehicleNumber, setVehicleNumber] = useState(presetVehicle);
  const [mileage, setMileage] = useState('');
  const [fuelLevel, setFuelLevel] = useState('');
  const [checklist, setChecklist] = useState<ChecklistState>(EMPTY_CHECKLIST);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [customerName, setCustomerName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [vehicleError, setVehicleError] = useState('');

  function toggleChecklist(key: ChecklistKey) {
    setChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (!vehicleNumber.trim()) {
      setVehicleError('Vehicle number is required.');
      return;
    }
    setVehicleError('');
    setError('');
    setSubmitting(true);

    try {
      const token = getMobileToken();
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadRentalPhotos(photos, token);
      }

      const parsedMileage = mileage.trim() ? parseInt(mileage, 10) : undefined;

      await mobileApi.post<{ eventId: string }>(copy.endpoint, {
        vehicleNumber: vehicleNumber.trim(),
        bookingId: presetJobId || undefined,
        mileage: Number.isFinite(parsedMileage) ? parsedMileage : undefined,
        fuelLevel: fuelLevel || undefined,
        checklist,
        notes: notes.trim() || undefined,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        customerConfirmed,
        customerName: customerName.trim() || undefined,
        ...(mode === 'check-in' && presetJobId
          ? { moveToIdle: true, detailingJobId: presetJobId }
          : {}),
      });

      router.replace(presetJobId ? `/m/rentals?jobId=${encodeURIComponent(presetJobId)}` : '/m/rentals');
    } catch (err) {
      setError(
        err instanceof MobileApiError ? err.message : 'Submission failed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const backButton = (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Go back"
      className="flex size-10 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-[var(--color-primary-50)] hover:text-[var(--color-primary-dark)]"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title={copy.title} subtitle={copy.subtitle} leading={backButton} />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pb-32" noValidate>
        <div className="mx-auto max-w-lg px-4 py-5">
          {/* ── Vehicle ─────────────────────────────────────────── */}
          <SectionHeader title="Vehicle" />
          {presetDetailNo && (
            <p className="mb-3 text-xs font-semibold text-neutral-600">
              Detail No. <span className="font-mono">{presetDetailNo}</span>
            </p>
          )}
          <div className="flex flex-col gap-4">
            <Input
              label="Vehicle No."
              inputSize="lg"
              value={vehicleNumber}
              onChange={(e) => {
                setVehicleNumber(e.target.value.toUpperCase());
                if (vehicleError) setVehicleError('');
              }}
              placeholder="e.g. SGP1234A"
              autoCapitalize="characters"
              autoComplete="off"
              error={vehicleError}
              required
              readOnly={Boolean(presetVehicle)}
            />

            <Input
              label="Mileage (km)"
              inputSize="lg"
              type="number"
              inputMode="numeric"
              min="0"
              value={mileage}
              onChange={(e) => setMileage(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="e.g. 45230"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="fuelLevel" className="label-th">Fuel Level</label>
              <select
                id="fuelLevel"
                value={fuelLevel}
                onChange={(e) => setFuelLevel(e.target.value)}
                className={cn(
                  'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                  'appearance-none transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                )}
              >
                <option value="">Select fuel level…</option>
                {FUEL_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* ── Condition Checklist ──────────────────────────────── */}
          <SectionHeader title="Condition Checklist" />
          <div className="grid grid-cols-2 gap-2">
            {CHECKLIST_ITEMS.map(({ key, label }) => (
              <label
                key={key}
                className={cn(
                  'flex cursor-pointer select-none items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors',
                  checklist[key]
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)]'
                    : 'border-neutral-200 bg-white hover:bg-neutral-50',
                )}
              >
                <input
                  type="checkbox"
                  checked={checklist[key]}
                  onChange={() => toggleChecklist(key)}
                  className={cn(
                    'size-5 rounded border-neutral-300 text-[var(--color-primary)]',
                    'focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-1',
                  )}
                />
                <span className="text-sm font-medium text-neutral-700">{label}</span>
              </label>
            ))}
          </div>

          {/* ── Notes ────────────────────────────────────────────── */}
          <SectionHeader title="Notes" />
          <Textarea
            label="Remarks"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Damage, condition, or handover notes…"
          />

          {/* ── Photos ───────────────────────────────────────────── */}
          <SectionHeader title="Photos" />
          <MobilePhotoPicker
            label="Vehicle Photos"
            value={photos}
            onChange={setPhotos}
            disabled={submitting}
          />

          {/* ── Customer Confirmation ────────────────────────────── */}
          <SectionHeader title="Customer Confirmation" />
          <div className="flex flex-col gap-4">
            <Input
              label="Customer Name"
              inputSize="lg"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Name of person confirming"
              autoComplete="off"
            />
            <label className="flex cursor-pointer select-none items-center gap-3 rounded-lg border border-neutral-200 bg-white px-3 py-3">
              <input
                type="checkbox"
                checked={customerConfirmed}
                onChange={(e) => setCustomerConfirmed(e.target.checked)}
                className={cn(
                  'size-5 rounded border-neutral-300 text-[var(--color-primary)]',
                  'focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-1',
                )}
              />
              <span className="text-sm font-medium text-neutral-700">
                Customer confirmed vehicle condition
              </span>
            </label>
          </div>

          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────── */}
      <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
        {error && (
          <p role="alert" className="mb-2 text-center text-sm font-medium text-red-600">
            {error}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          disabled={submitting}
          className="w-full font-semibold uppercase tracking-[0.06em]"
          onClick={handleSubmit}
        >
          {submitting ? copy.submittingLabel : copy.submitLabel}
        </Button>
      </div>
    </div>
  );
}
