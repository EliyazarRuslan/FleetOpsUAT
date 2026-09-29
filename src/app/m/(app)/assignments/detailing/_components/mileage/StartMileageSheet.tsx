'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { formatKm, MILEAGE_MAX, parseMileage, validateCurrentMileage } from '@/lib/mileage';
import OdometerReadout from './OdometerReadout';
import ServiceGauge from './ServiceGauge';

const MAX_DIGITS = String(MILEAGE_MAX).length;

interface StartMileageSheetProps {
  isOpen: boolean;
  onClose: () => void;
  vehicleNumber: string;
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  nextServiceKm: number | null;
  /** The job's reading from an earlier visit — context only, not a floor. */
  previousKm: number | null;
  starting: boolean;
  /** Server-side rejection from the last Start attempt. */
  serverError: string;
  onStart: (km: number) => void;
}

/**
 * The Start gate for a visit: the CCR/SRT keys in the odometer before the job
 * starts. The reading rolls onto a mechanical odometer as it is typed and the
 * service gauge shows where it sits against the fleet master's service
 * interval. Start unlocks only for a reading at or above the last servicing
 * mileage (the server re-checks).
 */
export default function StartMileageSheet({
  isOpen,
  onClose,
  vehicleNumber,
  lastServiceKm,
  lastServiceDate,
  nextServiceKm,
  previousKm,
  starting,
  serverError,
  onStart,
}: StartMileageSheetProps) {
  const [input, setInput] = useState('');
  const [attempted, setAttempted] = useState(false);

  const km = parseMileage(input);
  const error = validateCurrentMileage(input, lastServiceKm);
  // Hold the red state until the reading could plausibly be complete — no
  // scolding at the first keystroke of "8".
  const floorDigits = lastServiceKm != null ? String(lastServiceKm).length : 1;
  const showError = Boolean(error) && (attempted || input.length >= floorDigits);
  const valid = !error && km != null;

  function submit() {
    setAttempted(true);
    if (valid && !starting) onStart(km);
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="sheet-bottom"
      ariaLabel={`Start job — enter current mileage for ${vehicleNumber || 'this vehicle'}`}
      blockBackdropClose={starting}
      footer={
        <div className="flex gap-3">
          <Button type="button" variant="command" size="lg" className="flex-1" onClick={onClose} disabled={starting}>
            Not now
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[2]"
            onClick={submit}
            disabled={!valid || starting}
            loading={starting}
          >
            {starting ? 'Starting…' : 'Start Job'}
          </Button>
        </div>
      }
    >
      {/* Instrument band — the odometer lives on the dark cluster. */}
      <div className="relative overflow-hidden border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-[radial-gradient(circle,var(--color-primary)_0%,transparent_70%)] opacity-20"
        />
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
          Start visit · Odometer
        </p>
        <h2 className="mt-1 font-mono text-2xl font-semibold tracking-tight">{vehicleNumber || '—'}</h2>
        <div className="mt-4 flex justify-center">
          <OdometerReadout km={km} tone={showError ? 'alert' : 'default'} />
        </div>
      </div>

      <div className="flex flex-col gap-5 px-5 py-5">
        <label className="flex flex-col gap-1.5">
          <span className="label-th">
            Current mileage<span className="ml-1 text-[var(--color-danger)]">*</span>
          </span>
          <div
            className={cn(
              'flex items-center rounded-xl border-2 bg-white px-4 transition-colors focus-within:border-[var(--color-primary)]',
              showError ? 'border-[var(--color-gb-alert)]' : 'border-[var(--color-warm-border)]',
            )}
          >
            <input
              // Single-purpose sheet — focusing the only input opens the numeric keypad at once.
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/\D/g, '').slice(0, MAX_DIGITS))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); submit(); }
              }}
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="go"
              autoComplete="off"
              placeholder={lastServiceKm != null ? String(lastServiceKm) : 'e.g. 81204'}
              aria-invalid={showError}
              aria-describedby="start-mileage-help"
              className="h-14 min-w-0 flex-1 bg-transparent font-mono focus-visible:outline-none! text-2xl font-semibold tabular-nums text-charcoal outline-none placeholder:text-neutral-300"
            />
            <span className="font-mono text-sm font-bold uppercase text-neutral-400">km</span>
          </div>
          <span
            id="start-mileage-help"
            role={showError ? 'alert' : undefined}
            className={cn('text-xs', showError ? 'font-medium text-[var(--color-gb-alert)]' : 'text-neutral-500')}
          >
            {showError
              ? error
              : lastServiceKm != null
                ? `At least ${formatKm(lastServiceKm)} km — the last servicing mileage.`
                : 'No service record for this vehicle — enter the dashboard reading.'}
          </span>
        </label>

        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] px-3 py-2">
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Last servicing</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-charcoal">
              {lastServiceKm != null ? `${formatKm(lastServiceKm)} km` : '—'}
            </dd>
            {lastServiceDate && <dd className="font-mono text-2xs text-neutral-500">{lastServiceDate}</dd>}
          </div>
          <div className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] px-3 py-2">
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Previous visit</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-charcoal">
              {previousKm != null ? `${formatKm(previousKm)} km` : '—'}
            </dd>
          </div>
        </dl>

        <ServiceGauge currentKm={valid ? km : null} lastServiceKm={lastServiceKm} nextServiceKm={nextServiceKm} />

        {serverError && (
          <p role="alert" className="rounded-lg border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--color-gb-alert)]">
            {serverError}
          </p>
        )}
      </div>
    </Dialog>
  );
}
