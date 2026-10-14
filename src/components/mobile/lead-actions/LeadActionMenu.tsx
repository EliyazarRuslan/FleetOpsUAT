import { cn } from '@/lib/utils';
import type { LeadAction } from './types';

interface LeadActionMenuProps {
  proceeding?: boolean;
  onReview: () => void;
  onAssign: () => void;
  onProceed: () => void;
  /** Open the inline reason step for PEND / PEND_REPLACEMENT / CANCEL. */
  onChooseReason: (action: LeadAction) => void;
}

/** The lead's five calls: Review / Assign / Proceeding / Pend / Pend replacement / Cancel. */
export default function LeadActionMenu({
  proceeding,
  onReview,
  onAssign,
  onProceed,
  onChooseReason,
}: LeadActionMenuProps) {
  return (
    <div className="flex flex-col gap-2">
      <ActionRow
        label="Review job"
        hint="Open the full job details first — nothing starts"
        onClick={onReview}
      />
      <ActionRow
        label="Assign job"
        hint="Hand this job to another SRT"
        onClick={onAssign}
      />
      <ActionRow
        label={proceeding ? 'Taking the job…' : 'Proceeding'}
        hint="Take this job yourself and go"
        disabled={proceeding}
        onClick={onProceed}
      />
      <ActionRow
        label="Pend job"
        hint="Park the job with a reason"
        onClick={() => onChooseReason('PEND')}
      />
      <ActionRow
        label="Pend replacement"
        hint="Waiting on a replacement vehicle"
        onClick={() => onChooseReason('PEND_REPLACEMENT')}
      />
      <ActionRow
        label="Return to pool"
        hint="Put it back so any of No. 1, No. 2, or No. 3 can take it"
        onClick={() => onChooseReason('RETURN_POOL')}
      />
      <ActionRow
        label="Cancel job"
        hint="Cancel with a reason — removes it from the pool"
        tone="danger"
        onClick={() => onChooseReason('CANCEL')}
      />
    </div>
  );
}

function ActionRow({
  label,
  hint,
  onClick,
  tone,
  disabled,
}: {
  label: string;
  hint: string;
  onClick: () => void;
  tone?: 'danger';
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'interactive flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-left disabled:opacity-60',
        tone === 'danger'
          ? 'border-red-200 bg-red-50/60 text-red-700 hover:bg-red-50'
          : 'border-neutral-200 bg-white text-neutral-800 hover:border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]',
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className={cn('block text-mobile-label', tone === 'danger' ? 'text-red-500' : 'text-neutral-600')}>
          {hint}
        </span>
      </span>
      <ChevronIcon className={cn('size-4 shrink-0', tone === 'danger' ? 'text-red-400' : 'text-neutral-300')} />
    </button>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
    </svg>
  );
}
