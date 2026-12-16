'use client';

import { fmtRangeLabel } from '../_lib/format';

interface DateRangeBarProps {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  onResetToMonth: () => void;
  /** Set when the two dates are the wrong way round. */
  error?: string;
  /** Trailing controls — the list puts its search here, the dashboard its Excel download. */
  actions?: React.ReactNode;
}

const INPUT_CLASS =
  'interactive h-9 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm text-ink';

/**
 * The one control the whole page shares. Sticky at the top of the scroll area
 * so a manager can scan the list and change the window without scrolling back
 * up. It bleeds to the edges of <main> (cancelling its p-4 / sm:p-6) with an
 * opaque background, and sits above the detail table's own sticky header
 * (z-10), so content always scrolls beneath it rather than through it.
 */
export default function DateRangeBar({ from, to, onChange, onResetToMonth, error, actions }: DateRangeBarProps) {
  return (
    <div className="sticky top-0 z-20 -mx-4 border-y border-[var(--color-warm-border)] bg-[var(--color-surface)] px-4 py-3 sm:-mx-6 sm:px-6">
      <div data-toolbar className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-neutral-600">
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(event) => onChange({ from: event.target.value, to })}
            className={INPUT_CLASS}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-neutral-600">
          To
          <input
            type="date"
            value={to}
            min={from}
            onChange={(event) => onChange({ from, to: event.target.value })}
            className={INPUT_CLASS}
          />
        </label>
        <button
          type="button"
          onClick={onResetToMonth}
          className="interactive h-9 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-[var(--color-muted-bg)]"
        >
          This month
        </button>

        <p className="text-sm text-neutral-500" aria-live="polite">
          {error ? <span className="font-medium text-[var(--status-danger-fg)]">{error}</span> : fmtRangeLabel(from, to)}
        </p>

        {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
      </div>
    </div>
  );
}
