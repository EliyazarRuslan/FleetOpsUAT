'use client';

interface MobileBackButtonProps {
  onClick: () => void;
  disabled?: boolean;
  /** Accessible name — defaults to "Back". */
  label?: string;
}

/**
 * Leading back control for MobileHeader. 44px hit area per DESIGN.md §10;
 * the negative margin keeps the chevron optically flush with the title.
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
      className="-ml-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-[var(--color-primary-50)] hover:text-[var(--color-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] disabled:opacity-50"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );
}
