'use client';

import { cn } from '@/lib/utils';

interface MobileFilterChipProps {
  label: string;
  /** Rendered as a small pill after the label. Omit for count-less filters. */
  count?: number;
  selected: boolean;
  /** Red selected treatment — for urgent buckets (e.g. breakdowns). */
  urgent?: boolean;
  onClick: () => void;
}

/**
 * Horizontal-scroll filter chip shared by the mobile list screens
 * (recoveries, LTA, customer charges, vouchers). 44px hit area per
 * DESIGN.md §10; the selected state is the gold wash, not a solid fill.
 */
export default function MobileFilterChip({
  label,
  count,
  selected,
  urgent = false,
  onClick,
}: MobileFilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1',
        selected
          ? urgent
            ? 'border-[color:var(--color-danger)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
            : 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
          : 'border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]',
      )}
    >
      {label}
      {count != null && (
        <span
          className={cn(
            'rounded-full px-1.5 py-px text-[10px] font-semibold leading-none tabular-nums',
            selected ? 'bg-white/70' : 'bg-neutral-100 text-neutral-500',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}
