'use client';

import Spinner from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

interface ExcelIconButtonProps {
  reportLabel: string;
  downloading: boolean;
  disabled: boolean;
  /** Tooltip shown instead of the action name while the button is disabled. */
  disabledReason?: string;
  onClick: () => void;
  className?: string;
}

/** Quiet secondary action on a report row: download the workbook. */
export default function ExcelIconButton({
  reportLabel,
  downloading,
  disabled,
  disabledReason,
  onClick,
  className,
}: ExcelIconButtonProps) {
  const name = `Download ${reportLabel} as Excel`;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || downloading}
      aria-label={name}
      aria-busy={downloading || undefined}
      title={disabled ? disabledReason : name}
      className={cn(
        'interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised text-neutral-500',
        'hover:border-[var(--color-primary)] hover:text-ink',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-[var(--color-warm-border)] disabled:hover:text-neutral-500',
        className,
      )}
    >
      {downloading ? (
        <Spinner size="sm" />
      ) : (
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
      )}
    </button>
  );
}
