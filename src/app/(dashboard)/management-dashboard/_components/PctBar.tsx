'use client';

import { pct, pctTone } from '../_lib/format';
import { CspSpan } from '@/components/security/Csp';


const TONE_FILL: Record<string, string> = {
  success: 'var(--status-success-fg)',
  warning: 'var(--color-warning)',
  danger: 'var(--status-danger-fg)',
};

/** A percentage reading with an inline proportional bar. Shared by every table. */
export default function PctBar({ value, barClassName = 'hidden h-1.5 w-16 sm:block' }: { value: number; barClassName?: string }) {
  return (
    <span className="flex items-center justify-end gap-2">
      <span className={`relative overflow-hidden rounded-sm bg-neutral-100 ${barClassName}`} aria-hidden>
        <CspSpan className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: TONE_FILL[pctTone(value)] }} />
      </span>
      <span className="w-12 text-right font-semibold tabular-nums text-charcoal">{pct(value)}</span>
    </span>
  );
}
