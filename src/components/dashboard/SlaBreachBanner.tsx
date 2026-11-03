'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/format/number';
import { breachHref, breachLine, groupByVehicle, type SlaBreach, type VehicleBreachGroup } from './slaBreaches';

interface SlaResponse {
  success: boolean;
  data: SlaBreach[];
  summary: { total: number; breach: number; warn: number };
}

/** Vehicles listed before "+N more vehicles". */
const MAX_VEHICLES = 12;

const DOT_CLASS: Record<SlaBreach['severity'], string> = {
  breach: 'bg-[var(--color-danger)]',
  warn: 'bg-[var(--color-warning)]',
};

function headline(summary: SlaResponse['summary']): string {
  const hasBreach = summary.breach > 0;
  const main = hasBreach
    ? `${summary.breach} SLA ${plural(summary.breach, 'breach', 'breaches')}`
    : `${summary.warn} SLA ${plural(summary.warn, 'warning')}`;
  return hasBreach && summary.warn > 0 ? `${main} · ${summary.warn} ${plural(summary.warn, 'warning')}` : main;
}

/** One vehicle: plate + customer, then a link per breach to its case. */
function VehicleBreaches({ group }: { group: VehicleBreachGroup }) {
  return (
    <li className="rounded-md px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn('inline-block size-2 shrink-0 rounded-full', DOT_CLASS[group.severity])} aria-hidden />
        <span className="font-semibold">{group.vehicleNo ?? 'No plate'}</span>
        {group.customer && <span className="truncate text-xs opacity-80">· {group.customer}</span>}
      </div>
      <ul className="mt-0.5 space-y-0.5 pl-4">
        {group.items.map((b) => (
          <li key={b.id}>
            <Link
              href={breachHref(b)}
              className="interactive inline-flex max-w-full items-center gap-1.5 rounded px-1 text-xs underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30"
            >
              <span className={cn('inline-block size-1.5 shrink-0 rounded-full', DOT_CLASS[b.severity])} aria-hidden />
              <span className="truncate">{breachLine(b)}</span>
              <span aria-hidden>→</span>
            </Link>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * SLA breach banner on the Command Center. Polls /api/sla/breaches every 60s
 * and, when anything fires, shows a collapsible strip grouped by vehicle; each
 * line reads its age as "3d 6h" and opens the case it is about.
 */
export default function SlaBreachBanner() {
  const [expanded, setExpanded] = useState(false);
  const { data } = useQuery<SlaResponse>({
    queryKey: ['sla-breaches'],
    queryFn: async () => {
      const res = await fetch('/api/sla/breaches');
      if (!res.ok) throw new Error('SLA fetch failed');
      return res.json();
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const breaches = data?.data ?? [];
  const summary = data?.summary ?? { total: 0, breach: 0, warn: 0 };
  if (breaches.length === 0) return null;

  const hasBreach = summary.breach > 0;
  const groups = groupByVehicle(breaches);
  const hidden = groups.length - MAX_VEHICLES;

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="SLA breach alerts"
      className={cn(
        'rounded-xl border px-4 py-3 shadow-sm',
        hasBreach ? 'chip-danger' : 'chip-warning',
      )}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="interactive flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn('inline-block size-2.5 shrink-0 rounded-full', DOT_CLASS[hasBreach ? 'breach' : 'warn'], hasBreach && 'motion-safe:animate-pulse')} aria-hidden />
          <span className="text-sm font-bold">{headline(summary)}</span>
          <span className="text-xs font-medium opacity-80">
            on {groups.length} {plural(groups.length, 'vehicle')}
          </span>
        </span>
        <svg
          className={cn('size-4 shrink-0 transition-transform', expanded && 'rotate-90')}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {expanded && (
        <ul className="mt-3 grid gap-x-4 border-t border-current/10 pt-2 text-sm sm:grid-cols-2">
          {groups.slice(0, MAX_VEHICLES).map((g) => <VehicleBreaches key={g.key} group={g} />)}
          {hidden > 0 && (
            <li className="px-2 py-1 text-xs opacity-80">+{hidden} more {plural(hidden, 'vehicle')}</li>
          )}
        </ul>
      )}
    </section>
  );
}
