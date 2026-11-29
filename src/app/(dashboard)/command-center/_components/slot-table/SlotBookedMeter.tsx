'use client';

import { CspSpan } from '@/components/security/Csp';
import { slotMeter } from '../../_lib/plannerDisplay';

/**
 * Slot header readout: a 6px booked bar and "8 of 9 booked". Booked follows
 * the shared counting rule (../../_lib/boardCounts): every job of the day in
 * the lane except cancelled ones. An uncapped lane shows its job count.
 */
export default function SlotBookedMeter({ count, max }: { count: number; max?: number }) {
  const meter = slotMeter(count, max);
  if (!meter) return <span className="cc-caption whitespace-nowrap tabular-nums">{count} {count === 1 ? 'job' : 'jobs'}</span>;
  return (
    <span className="inline-flex items-center gap-2" title={`${meter.label} today, including done and ready-to-return jobs`}>
      <span
        role="progressbar"
        aria-label={meter.label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={count}
        className="cc-meter"
        data-tone={meter.tone}
      >
        <CspSpan style={{ width: `${meter.pct}%` }} />
      </span>
      <span className="cc-caption whitespace-nowrap tabular-nums">{meter.label}</span>
    </span>
  );
}
