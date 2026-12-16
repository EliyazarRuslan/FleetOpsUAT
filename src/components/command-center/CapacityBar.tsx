'use client';

import { capacityState } from './capacity';
import { CspSpan } from '@/components/security/Csp';

const FILL: Record<ReturnType<typeof capacityState>['tone'], string> = {
  neutral: 'bg-neutral-400',
  warning: 'bg-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-fg)]',
};

/**
 * Slot capacity readout: a thin progress bar plus "booked/capacity". Booked
 * follows the shared counting rule (command-center/_lib/boardCounts): every
 * job of the day in the lane except cancelled ones.
 * Colour only when the lane is tight (≥80%) or full/over. Untimed lanes
 * (no capacity) show the plain count.
 */
export default function CapacityBar({
  count,
  max,
  passed = false,
}: {
  count: number;
  max?: number;
  /** Slot end time is in the past — dim the bar */
  passed?: boolean;
}) {
  if (!max) return <span className="text-sm tabular-nums text-neutral-600">{count}</span>;
  const { pct, tone, note } = capacityState(count, max);
  return (
    <span
      // polish-allow:disabled-fade This time slot has passed.
      className={`inline-flex items-center gap-2 ${passed ? 'opacity-50' : ''}`}
      title={`${count} of ${max} booked today, including done and ready-to-return jobs`}
    >
      <span
        role="progressbar"
        aria-label={`${count} of ${max} booked${note ? ` · ${note}` : ''}`}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={count}
        className="block h-1 w-16 overflow-hidden rounded-xs bg-neutral-200"
      >
        <CspSpan className={`block h-full rounded-xs ${FILL[tone]}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={`whitespace-nowrap text-sm tabular-nums ${tone === 'danger' ? 'text-[var(--status-danger-fg)]' : 'text-neutral-600'}`}>
        {count}/{max}{note && ` · ${note}`}
      </span>
    </span>
  );
}
