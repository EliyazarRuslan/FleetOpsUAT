import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatKm, MILEAGE_MAX } from '@/lib/mileage';
import { fmtIsoDate } from '@/lib/sgTime';

const MAX_DIGITS = String(MILEAGE_MAX).length;

const SERVICING_FLOOR_LABEL = 'the last servicing mileage';
/** The floor error from validateCurrentMileage — the only one a wrong fleet figure can cause. */
const FLOOR_ERROR_PREFIX = 'Cannot be less than';
/** A CCR cannot fix the fleet master; the CCE can (Fleet row → Last SVC → Edit). */
const CCE_HINT = 'Wrong last servicing? Ask your CCE to correct it on the Fleet page.';

/** Numbered, required step heading — the badge turns to a check once done. */
export function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="flex items-center gap-2 label-th">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-5 items-center justify-center rounded-full font-mono text-3xs font-bold transition-colors',
            done ? 'bg-[var(--color-success)] text-white' : 'bg-charcoal text-[var(--color-primary)]',
          )}
        >
          {done ? '✓' : n}
        </span>
        {title}
        <span className="text-[var(--color-danger)]">*</span>
      </h3>
      {children}
    </section>
  );
}

/** Odometer entry with its floor hint / error line. */
export function MileageInput({
  value, onChange, showError, error, floorKm, floorLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  showError: boolean;
  error: string | null;
  floorKm: number | null;
  floorLabel?: string;
}) {
  const hint = floorKm != null
    ? `At least ${formatKm(floorKm)} km — ${floorLabel ?? SERVICING_FLOOR_LABEL}.`
    : 'No service record for this vehicle — enter the dashboard reading.';
  const servicingFloorBlocked = showError
    && (floorLabel ?? SERVICING_FLOOR_LABEL) === SERVICING_FLOOR_LABEL
    && error?.startsWith(FLOOR_ERROR_PREFIX) === true;
  return (
    <>
      <div
        className={cn(
          'flex items-center rounded-md border-2 bg-white px-4 transition-colors focus-within:border-[var(--color-primary)]',
          showError ? 'border-[var(--color-gb-alert)]' : 'border-[var(--color-warm-border)]',
        )}
      >
        <input
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, MAX_DIGITS))}
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="next"
          autoComplete="off"
          aria-label="Current mileage"
          aria-invalid={showError}
          aria-describedby="dash-mileage-help"
          placeholder={floorKm != null ? String(floorKm) : 'e.g. 81204'}
          className="h-14 min-w-0 flex-1 bg-transparent font-mono text-2xl font-semibold tabular-nums text-charcoal outline-none placeholder:text-neutral-300 focus-visible:outline-none!"
        />
        <span className="font-mono text-sm font-bold uppercase text-neutral-400">km</span>
      </div>
      <span
        id="dash-mileage-help"
        role={showError ? 'alert' : undefined}
        className={cn('text-xs', showError ? 'font-medium text-[var(--color-gb-alert)]' : 'text-neutral-500')}
      >
        {showError ? error : hint}
      </span>
      {servicingFloorBlocked && (
        <span className="text-xs text-neutral-500">{CCE_HINT}</span>
      )}
    </>
  );
}

function Tile({ label, km, sub }: { label: string; km: number | null; sub?: string | null }) {
  return (
    <div className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] px-3 py-2">
      <dt className="text-mobile-label font-semibold uppercase tracking-label text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm font-semibold text-charcoal">{km != null ? `${formatKm(km)} km` : '—'}</dd>
      {sub && <dd className="font-mono text-mobile-label text-neutral-600">{sub}</dd>}
    </div>
  );
}

/** Last servicing + an earlier reading, for context while typing. */
export function ReadingContext({
  lastServiceKm, lastServiceDate, previousKm, previousLabel,
}: {
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  previousKm: number | null;
  previousLabel: string;
}) {
  return (
    <dl className="grid grid-cols-2 gap-3">
      <Tile label="Last servicing" km={lastServiceKm} sub={lastServiceDate ? fmtIsoDate(lastServiceDate) : null} />
      <Tile label={previousLabel} km={previousKm} />
    </dl>
  );
}
