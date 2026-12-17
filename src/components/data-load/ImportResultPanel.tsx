'use client';

import { useState, type ReactNode } from 'react';
import { FOCUS_RING } from '@/components/ui/controlStates';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { cn } from '@/lib/utils';
import { fmtCount } from '@/lib/format/number';

/* ----------------------------------------------------------------------------
 * ImportResultPanel — step 3 of the data-load upload wizards: the "Import
 * complete" summary with a caller-supplied badge row, an optional note, and a
 * collapsible list of rows that failed to import. Owns the errors-open toggle
 * (it remounts fresh on each new result, so no reset wiring is needed).
 * -------------------------------------------------------------------------- */

interface ImportResultPanelProps {
  fileName?: string;
  /** Outcome badges (created / updated / …) rendered before the error count. */
  badges: ReactNode;
  /** Optional line under the badges, e.g. a downstream-sync summary. */
  note?: ReactNode;
  errors: string[];
  onReset: () => void;
}

export default function ImportResultPanel({ fileName, badges, note, errors, onReset }: ImportResultPanelProps) {
  const [errorsOpen, setErrorsOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="card flex flex-col gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--status-success-bg)] shrink-0">
            <svg className="size-5 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-ink">Import complete</p>
            <p className="text-xs text-neutral-500 mt-0.5">{fileName}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {badges}
          {errors.length > 0 && (
            <StatusBadge tone="danger">{fmtCount(errors.length, 'error')}</StatusBadge>
          )}
        </div>

        {note}

        {errors.length > 0 && (
          <div className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50">
            <button
              type="button"
              onClick={() => setErrorsOpen((o) => !o)}
              aria-expanded={errorsOpen}
              className={cn('dashboard-touch flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-[var(--status-danger-fg)] rounded-md', FOCUS_RING)}
            >
              <span>{fmtCount(errors.length, 'row')} could not be imported</span>
              <svg
                className={cn('size-4 transition-transform', errorsOpen && 'rotate-180')}
                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </button>
            {errorsOpen && (
              <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-[var(--status-danger-border)] px-4 py-2.5">
                {errors.map((err) => (
                  <li key={err} className="text-xs text-[var(--status-danger-fg)]">{err}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <Button type="button" variant="command" onClick={onReset}>
        Upload another
      </Button>
    </div>
  );
}
