'use client';

import type { CompareResult } from '@/lib/vehicleCondition/compare';
import type { EnergyKind } from '@/lib/vehicleCondition/types';
import { cn } from '@/lib/utils';
import { compareLines, type CompareTone } from './readingsModel';

const TONE: Readonly<Record<CompareTone, string>> = {
  success: 'text-[var(--status-success-fg)]',
  warning: 'text-[var(--status-warning-fg)]',
  danger: 'text-[var(--status-danger-fg)]',
  neutral: 'text-charcoal',
};

const RAIL: Readonly<Record<CompareTone, string>> = {
  success: 'bg-[var(--color-success)]',
  warning: 'bg-[var(--color-warning)]',
  danger: 'bg-[var(--color-danger)]',
  neutral: 'bg-[var(--color-neutral-300)]',
};

/** "Since check-out": km driven, fuel / battery change, new damage — colour + words, never colour alone. */
export default function ComparePanel({ compare, energy, batteryPct = null }: { compare: CompareResult; energy: EnergyKind | null; batteryPct?: number | null }) {
  const lines = compareLines(compare, energy, batteryPct);
  return (
    <section aria-label="Since check-out" className="overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
      <h5 className="border-b border-[var(--color-warm-border)] px-3 py-2 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
        Since check-out
      </h5>
      <dl className="divide-y divide-[var(--color-warm-border)]">
        {lines.map((l) => (
          <div key={l.key} className="relative flex items-center justify-between gap-3 py-2 pl-4 pr-3">
            <span aria-hidden className={cn('absolute inset-y-2 left-0 w-1 rounded-r-full', RAIL[l.tone])} />
            <dt className="min-w-0 flex-1 text-mobile-support text-neutral-600">
              {l.label}
              {l.detail && <span role="status" className="block text-mobile-label text-neutral-500">{l.detail}</span>}
            </dt>
            <dd className={cn('max-w-[55%] text-right font-mono text-mobile-support font-semibold tabular-nums min-[360px]:text-mobile-body', TONE[l.tone])}>{l.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
