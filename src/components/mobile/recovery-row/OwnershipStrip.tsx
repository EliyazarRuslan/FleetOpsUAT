import { cn } from '@/lib/utils';
import type { RecoveryDto } from '@/lib/mobile/types';

interface OwnershipStripProps {
  recovery: RecoveryDto;
  unclaimed: boolean;
  /** Renders the Accept button on unclaimed pool rows. */
  onAccept?: () => void;
  accepting?: boolean;
}

/** Ownership strip: unclaimed pool / mine + lifecycle / taken by other. */
export default function OwnershipStrip({ recovery, unclaimed, onAccept, accepting }: OwnershipStripProps) {
  return (
    <div className="relative z-10 -mx-4 -mb-4 mt-1 flex items-center gap-2 border-t border-[var(--color-warm-border)] px-4 py-2">
      {unclaimed ? (
        <>
          <span className="flex items-center gap-1.5 text-2xs font-semibold tracking-wide text-amber-700 uppercase">
            <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-amber-500" />
            Open pool
          </span>
          {onAccept && (
            <button
              type="button"
              onClick={(e) => {
                // Keep the card-body open handler from stealing this tap
                // (negative-margin hit area on the row body overlaps the strip).
                e.preventDefault();
                e.stopPropagation();
                onAccept();
              }}
              disabled={accepting}
              className={cn(
                'interactive relative z-10 ml-auto rounded-lg bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-bold text-[var(--color-on-primary)]',
                'active:scale-[0.97] disabled:opacity-60',
              )}
            >
              {accepting ? 'Accepting…' : 'Accept Job'}
            </button>
          )}
        </>
      ) : recovery.mine ? (
        <>
          <span className="rounded bg-[var(--color-primary)]/15 px-1.5 py-0.5 text-3xs font-bold tracking-wide text-[var(--color-primary-dark,#b47500)] uppercase">
            Mine
          </span>
          <RecoveryStepper current={recovery.recoveryStatus ?? 'DISPATCHED'} />
        </>
      ) : (
        <span className="truncate text-2xs text-neutral-500">
          Taken by <span className="font-semibold text-neutral-700">{recovery.assigneeName}</span>
        </span>
      )}
    </div>
  );
}

const STEPPER_STEPS = ['DISPATCHED', 'ONSITE', 'RECOVERED'] as const;
const STEPPER_LABELS: Record<(typeof STEPPER_STEPS)[number], string> = {
  DISPATCHED: 'Dispatched',
  ONSITE: 'On site',
  RECOVERED: 'Recovered',
};

/** Compact 3-step lifecycle: Dispatched → On Site → Recovered. */
function RecoveryStepper({ current }: { current: string }) {
  const steps = STEPPER_STEPS;
  const labels = STEPPER_LABELS;
  const idx = Math.max(0, steps.indexOf(current as (typeof steps)[number]));
  return (
    <span className="ml-auto flex items-center gap-1" aria-label={`Status: ${labels[steps[idx]]}`}>
      {steps.map((s, i) => (
        <span key={s} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden className="h-px w-2.5 bg-neutral-300" />}
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              i < idx ? 'bg-emerald-400' : i === idx ? 'bg-[var(--color-primary)]' : 'bg-neutral-300',
            )}
          />
        </span>
      ))}
      <span className="ml-1 text-3xs font-semibold text-neutral-500">{labels[steps[idx]]}</span>
    </span>
  );
}
