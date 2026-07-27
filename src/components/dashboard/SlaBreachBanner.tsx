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
    ? 'border-red-300 bg-red-50 text-red-900'
    : 'border-amber-300 bg-amber-50 text-amber-900';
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
          <span className="rounded-full bg-white/60 px-2 py-0.5 text-[11px] font-bold tabular-nums">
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
        <ul className="mt-3 divide-y divide-current/10 border-t border-current/10 pt-2">
          {breaches.slice(0, 20).map((b) => (
            <li key={b.id} className="py-1.5">
              <Link
                href={b.href}
                className="interactive flex items-start justify-between gap-3 rounded-md px-2 py-1 text-sm hover:bg-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/30"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        b.severity === 'breach'
                          ? 'bg-red-200 text-red-900'
                          : 'bg-amber-200 text-amber-900'
                      }`}
                    >
                      {TYPE_LABEL[b.type] ?? b.type}
                    </span>
                    <span className="font-semibold">{b.vehicleNo ?? '—'}</span>
                    {b.customer && (
                      <span className="text-xs opacity-80 truncate">· {b.customer}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs opacity-90">{b.message}</p>
                </div>
                <svg
                  className="mt-1 size-3.5 shrink-0 opacity-60"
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
          {breaches.length > 20 && (
            <li className="py-1.5 text-center text-xs opacity-70">
              +{breaches.length - 20} more
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
