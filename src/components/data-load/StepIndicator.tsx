import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * StepIndicator — the "Upload → Review → Result" progress rail shared by the
 * data-load upload wizards. Fully presentational: the parent resolves the
 * active step into a 0-based index.
 * -------------------------------------------------------------------------- */

interface StepIndicatorProps {
  /** Ordered step labels, e.g. ['Upload', 'Review', 'Result']. */
  labels: ReadonlyArray<string>;
  /** 0-based index of the current step. */
  activeIndex: number;
}

export default function StepIndicator({ labels, activeIndex }: StepIndicatorProps) {
  return (
    <ol className="flex items-center gap-2" aria-label="Upload progress">
      {labels.map((label, i) => {
        const state = i < activeIndex ? 'done' : i === activeIndex ? 'current' : 'upcoming';
        return (
          <li key={label} className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors',
                state === 'done' && 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
                state === 'current' && 'bg-[var(--color-primary)] text-[var(--color-on-primary)]',
                state === 'upcoming' && 'bg-neutral-100 text-neutral-500',
              )}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              {state === 'done' ? (
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <span className={cn('text-xs font-medium truncate', state === 'current' ? 'text-ink' : 'text-neutral-500')}>
              {label}
            </span>
            {i < labels.length - 1 && <span aria-hidden className="hidden sm:block h-px w-8 bg-neutral-200" />}
          </li>
        );
      })}
    </ol>
  );
}
