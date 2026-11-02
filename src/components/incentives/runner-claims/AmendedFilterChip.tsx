'use client';

interface AmendedFilterChipProps {
  active: boolean;
  onToggle: () => void;
}

/** Toggle chip: list only the claims whose figures were amended after filing. */
export default function AmendedFilterChip({ active, onToggle }: AmendedFilterChipProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      className={`interactive inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[var(--tracking-label)] transition-colors ${
        active
          ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
          : 'border-[var(--color-warm-border)] bg-surface-raised text-[var(--color-primary-accessible)] hover:bg-[var(--color-cream)]'
      }`}
    >
      Amended
    </button>
  );
}
