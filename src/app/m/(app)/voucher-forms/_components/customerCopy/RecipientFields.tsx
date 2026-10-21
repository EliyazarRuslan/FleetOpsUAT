'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import { emailErrors, MAX_RECIPIENTS, NOTE_MAX } from './customerCopyModel';
import type { RecipientRow } from './useCustomerCopy';

interface RecipientFieldsProps {
  rows: readonly RecipientRow[];
  note: string;
  disabled: boolean;
  /** Show problems only once the CCR has tried to send or left a field. */
  showErrors: boolean;
  onEmail: (i: number, v: string) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
  onNote: (v: string) => void;
}

/** Up to three addresses (first one required) and an optional note. */
export default function RecipientFields({ rows, note, disabled, showErrors, onEmail, onAdd, onRemove, onNote }: RecipientFieldsProps) {
  const base = useId();
  const emails = rows.map((r) => r.value);
  const errors = emailErrors(emails);
  return (
    <div className="flex flex-col gap-3">
      {rows.map(({ key, value }, i) => {
        const id = `${base}-email-${key}`;
        const err = showErrors ? errors[i] : '';
        return (
          <div key={key} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-mobile-label font-semibold text-neutral-600">
              {i === 0 ? 'Customer email' : `Also send to (${i + 1})`}
            </label>
            <div className="flex items-center gap-2">
              <input
                id={id}
                type="email"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={value}
                disabled={disabled}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? `${id}-err` : undefined}
                onChange={(e) => onEmail(i, e.target.value)}
                placeholder="name@company.com"
                className={cn(
                  'h-12 w-full min-w-0 rounded-lg border bg-white px-3 text-mobile-body text-charcoal placeholder:text-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
                  err ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]',
                )}
              />
              {i > 0 && (
                <button
                  type="button"
                  onClick={() => onRemove(i)}
                  disabled={disabled}
                  aria-label={`Remove address ${i + 1}`}
                  className="interactive flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-600"
                >
                  <svg aria-hidden className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>
            {err && (
              <p id={`${id}-err`} className="text-mobile-label font-medium text-[var(--status-danger-fg)]">
                {err}
              </p>
            )}
          </div>
        );
      })}
      {emails.length < MAX_RECIPIENTS && (
        <button
          type="button"
          onClick={onAdd}
          disabled={disabled}
          className="interactive self-start rounded-full px-1 py-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
        >
          + Add another
        </button>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-note`} className="text-mobile-label font-semibold text-neutral-600">
          Note <span className="font-normal text-neutral-500">(optional)</span>
        </label>
        <textarea
          id={`${base}-note`}
          rows={2}
          maxLength={NOTE_MAX}
          value={note}
          disabled={disabled}
          onChange={(e) => onNote(e.target.value)}
          className="w-full resize-none rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-2 text-mobile-body text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        />
      </div>
    </div>
  );
}
