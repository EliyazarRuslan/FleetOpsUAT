'use client';

import { fmtRangeLabel } from '../_lib/format';

interface DateRangeBarProps {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  onResetToMonth: () => void;
  /** Set when the two dates are the wrong way round. */
  error?: string;
  /** Trailing controls — the dashboard puts its Excel download here. */
  actions?: React.ReactNode;
}

const INPUT_CLASS =
  'interactive h-9 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm text-ink';

/**
 * The one control the whole page shares. Sticky under the header so a manager
 * can scan the list and change the window without scrolling back up.
 */
export default function DateRangeBar({ from, to, onChange, onResetToMonth, error, actions }: DateRangeBarProps) {
  return (
    <div className="sticky top-0 z-10 -mx-4 border-b border-[var(--color-warm-border)] bg-[var(--color-surface)]/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:px-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="label-section">Date range</p>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            <span className="sr-only sm:not-sr-only">From</span>
            <input
              type="date"
              value={from}
              max={to}
              onChange={(event) => onChange({ from: event.target.value, to })}
              className={INPUT_CLASS}
              aria-label="Range start date"
            />
          </label>
          <span aria-hidden className="text-neutral-400">—</span>
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            <span className="sr-only sm:not-sr-only">To</span>
            <input
              type="date"
              value={to}
              min={from}
              onChange={(event) => onChange({ from, to: event.target.value })}
              className={INPUT_CLASS}
              aria-label="Range end date"
            />
          </label>
          <button
            type="button"
            onClick={onResetToMonth}
            className="interactive h-9 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-[var(--color-muted-bg)]"
          >
            This month
          </button>
        </div>

        <p className="text-sm text-neutral-500 sm:ml-auto">
          {error ? <span className="font-medium text-[var(--status-danger-fg)]">{error}</span> : fmtRangeLabel(from, to)}
        </p>

        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
