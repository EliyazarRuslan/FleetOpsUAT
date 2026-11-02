'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

interface SlaBreach {
  id: string;
  type: string;
  severity: 'warn' | 'breach';
  vehicleNo: string | null;
  customer: string | null;
  thresholdMinutes: number;
  actualMinutes: number;
  message: string;
  href: string;
}

interface SlaResponse {
  success: boolean;
  data: SlaBreach[];
  summary: { total: number; breach: number; warn: number };
}

const TYPE_LABEL: Record<string, string> = {
  RECOVERY_IDLE: 'Recovery idle',
  WAITLIST_AGED: 'Waitlist aged',
  BREAKDOWN_NO_REPL: 'No replacement',
  RTR_AGED: 'Return overdue',
};

/** Group the already-sorted breach list by type, preserving the API's
 *  severity-then-age ordering within each group and across group order. */
function groupByType(breaches: SlaBreach[]): { type: string; items: SlaBreach[] }[] {
  const groups: { type: string; items: SlaBreach[] }[] = [];
  const byType = new Map<string, SlaBreach[]>();
  for (const b of breaches) {
    let bucket = byType.get(b.type);
    if (!bucket) {
      bucket = [];
      byType.set(b.type, bucket);
      groups.push({ type: b.type, items: bucket });
    }
    bucket.push(b);
  }
  return groups;
}

/**
 * SLA Breach banner — read-only Phase 6 starter. Polls every 60s and
 * renders a collapsible alert strip when any breach or warning fires.
 *
 * Currently reads /api/sla/breaches which queries operational tables
 * directly. Will switch to fc_job_events once Phase 2/3 producers wire
 * appendEvent() into status-change handlers.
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
  const tone = hasBreach
    ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
    : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]';
  const dotTone = hasBreach ? 'bg-red-500' : 'bg-amber-500';

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="SLA breach alerts"
      className={`rounded-xl border ${tone} px-4 py-3 shadow-sm`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="interactive flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-block size-2.5 shrink-0 rounded-full ${dotTone} ${hasBreach ? 'animate-pulse' : ''}`} aria-hidden />
          <span className="text-sm font-bold">
            {hasBreach
              ? `${summary.breach} SLA breach${summary.breach === 1 ? '' : 'es'}`
              : `${summary.warn} SLA warning${summary.warn === 1 ? '' : 's'}`}
            {hasBreach && summary.warn > 0 && (
              <span className="font-medium opacity-80"> · {summary.warn} warning{summary.warn === 1 ? '' : 's'}</span>
            )}
          </span>
        </div>
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-surface-raised/60 px-2 py-0.5 text-2xs font-bold tabular-nums">
            {summary.total}
          </span>
          <svg
            className={`size-4 transition-transform ${expanded ? 'rotate-90' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-current/10 pt-2.5">
          {groupByType(breaches).map(({ type, items }) => (
            <section key={type} aria-label={TYPE_LABEL[type] ?? type}>
              <h3 className="flex items-center gap-2 px-2 text-3xs font-bold uppercase tracking-wider opacity-70">
                {TYPE_LABEL[type] ?? type}
                <span className="tabular-nums">{items.length}</span>
              </h3>
              <ul className="mt-1">
                {items.slice(0, 10).map((b) => (
                  <li key={b.id}>
                    <Link
                      href={b.href}
                      className="interactive flex items-center justify-between gap-3 rounded-md px-2 py-1 text-sm hover:bg-surface-raised/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className={`inline-block size-1.5 shrink-0 rounded-full ${
                            b.severity === 'breach' ? 'bg-red-500' : 'bg-amber-500'
                          }`}
                          aria-hidden
                        />
                        <span className="font-semibold">{b.vehicleNo ?? '—'}</span>
                        {b.customer && (
                          <span className="truncate text-xs opacity-80">· {b.customer}</span>
                        )}
                        <span className="text-xs opacity-80">— {b.message}</span>
                      </div>
                      <svg
                        className="size-3.5 shrink-0 opacity-60"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                  </li>
                ))}
                {items.length > 10 && (
                  <li className="px-2 py-1 text-xs opacity-70">+{items.length - 10} more</li>
                )}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
