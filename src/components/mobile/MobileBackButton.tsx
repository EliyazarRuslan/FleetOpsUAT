'use client';

interface MobileBackButtonProps {
  onClick: () => void;
  disabled?: boolean;
  /** Accessible name — defaults to "Back". */
  label?: string;
}

/**
 * Leading back control for MobileHeader. 44px hit area per DESIGN.md §10.
 */
export default function MobileBackButton({
  onClick,
  disabled = false,
  label = 'Back',
}: MobileBackButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-mobile-control text-charcoal transition-colors hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] disabled:opacity-50"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" />
      </svg>
    </button>
  );
}
