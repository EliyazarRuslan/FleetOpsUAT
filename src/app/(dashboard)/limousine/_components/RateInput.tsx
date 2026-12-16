'use client';

import { cleanRateFieldInput, isRateFieldValueValid } from '@/lib/limousineRates';
import type { RateKind } from '../_lib/rateCells';

/** Rate table cell classes, shared with Subcon Rates so both read the same. */
export const RATE_TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 font-bold text-ink';
export const RATE_TD = 'border border-[var(--color-warm-border)] px-2 py-1.5';

/** A rate cell being edited: "SGD [ 95 ]" or "[ 3 ] hrs". */
export function RateInput({ id, label, field, value, onChange }: { id: string; label: string; field: RateKind; value: string; onChange: (v: string) => void }) {
  const ok = isRateFieldValueValid(field, value);
  const hours = field.kind === 'hours';
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex items-center justify-center gap-1">
        {!hours && <span className="text-xs text-neutral-500" aria-hidden="true">SGD</span>}
        <input id={id} inputMode={hours ? 'numeric' : 'decimal'} autoComplete="off" value={value} onChange={(e) => onChange(cleanRateFieldInput(field, e.target.value))} placeholder="—" aria-invalid={!ok}
          className={`dashboard-control h-8 ${hours ? 'w-16' : 'w-24'} rounded-md border bg-surface-raised px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${ok ? 'border-[var(--color-control-border)]' : 'border-[var(--color-danger)]'}`} />
        {hours && <span className="text-xs text-neutral-500" aria-hidden="true">hrs</span>}
      </div>
    </>
  );
}
