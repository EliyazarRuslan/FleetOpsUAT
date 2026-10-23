'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { fmtCount, fmtInt, fmtMoney } from '@/lib/format/number';
import type { VehicleAccidentSummary } from '../_lib/types';

const SEVERITY: Record<'MINOR' | 'MAJOR', { label: string; tone: 'warning' | 'danger' }> = {
  MINOR: { label: 'Minor', tone: 'warning' },
  MAJOR: { label: 'Major', tone: 'danger' },
};

/**
 * Accident band on the Vehicle History header (accident management on):
 * incidents in the last 12 months / all time, days off the road, what the
 * repairs cost and the worst severity seen. Register cases from before
 * incident numbers are counted separately rather than guessed into these.
 */
export default function VehicleAccidentStrip({ summary }: { summary: VehicleAccidentSummary }) {
  const worst = summary.worstSeverity ? SEVERITY[summary.worstSeverity] : null;
  const stats = [
    { label: 'Incidents · 12 months', value: `${fmtInt(summary.incidents12m)} of ${fmtInt(summary.incidentsAll)}` },
    { label: 'Days off the road', value: fmtCount(summary.downtimeDays, 'day') },
    { label: 'Accident cost', value: fmtMoney(summary.repairCost) },
  ];

  return (
    <section aria-labelledby="vh-accidents-heading" className="border-t border-[var(--color-warm-border)] px-5 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="vh-accidents-heading" className="label-th">Accidents</h3>
        {summary.legacyCases > 0 && (
          <p className="text-xs text-neutral-500">+ {fmtCount(summary.legacyCases, 'register case')} from before incident numbers</p>
        )}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="text-xs text-neutral-500">{s.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold tabular-nums text-charcoal">{s.value}</dd>
          </div>
        ))}
        <div className="min-w-0">
          <dt className="text-xs text-neutral-500">Worst severity</dt>
          <dd className="mt-0.5 text-sm">
            {worst ? <StatusBadge tone={worst.tone}>{worst.label}</StatusBadge> : <span className="font-semibold text-charcoal">None</span>}
          </dd>
        </div>
      </dl>
    </section>
  );
}
