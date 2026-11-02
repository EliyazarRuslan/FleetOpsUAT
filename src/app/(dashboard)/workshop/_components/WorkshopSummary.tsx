'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';

/* ----------------------------------------------------------------------------
 * WorkshopSummary — dashboard band for the top of the Workshop page.
 *
 * Feeds the spec's "Workshop dashboard" view: repair status mix, per-workshop
 * load (active count + avg days in), and vehicles estimated ready within the
 * next 3 days (overdue highlighted). Data from GET /api/workshop/summary,
 * refetched every 60s.
 * -------------------------------------------------------------------------- */

interface StatusCount {
  status: string;
  count: number;
}

interface WorkshopLoad {
  workshopName: string;
  active: number;
  avgDays: number;
}

interface ReadySoonJob {
  id: string;
  vehicleNumber: string;
  workshopName: string;
  estimatedReadyAt: string;
}

interface SummaryData {
  byStatus: StatusCount[];
  byWorkshop: WorkshopLoad[];
  readySoon: ReadySoonJob[];
}

/** Canonical workflow order for the stat cards row. */
const STATUS_ORDER = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED'];

function sortByWorkflow(byStatus: StatusCount[]): StatusCount[] {
  return [...byStatus].sort((a, b) => {
    const ai = STATUS_ORDER.indexOf(a.status);
    const bi = STATUS_ORDER.indexOf(b.status);
    return (ai === -1 ? STATUS_ORDER.length : ai) - (bi === -1 ? STATUS_ORDER.length : bi);
  });
}

const formatReadyDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' });

const isOverdue = (iso: string) => new Date(iso).getTime() < Date.now();

export default function WorkshopSummary() {
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: SummaryData }>({
    queryKey: ['workshop-summary'],
    queryFn: async () => {
      const res = await fetch('/api/workshop/summary');
      if (!res.ok) throw new Error(`Failed to load workshop summary (${res.status})`);
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  // Quietly collapse on error — the page table below remains the primary surface.
  if (isError) return null;

  if (isLoading || !data?.data) {
    return (
      <div className="signature-stats grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3" aria-hidden role="presentation">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="card p-4">
            <div className="h-3 w-16 rounded bg-neutral-100 animate-pulse" />
            <div className="mt-2 h-7 w-10 rounded bg-neutral-100 animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  const { byStatus, byWorkshop, readySoon } = data.data;
  const statuses = sortByWorkflow(byStatus);
  const workshops = [...byWorkshop].sort((a, b) => b.active - a.active || a.workshopName.localeCompare(b.workshopName));
  const visibleWorkshops = showAll ? workshops : workshops.slice(0, 5);

  return (
    <div className="space-y-3">
      {/* Status mix — one stat card per non-cancelled status */}
      {statuses.length > 0 && (
        <div className="signature-stats grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
          {statuses.map((s) => (
            <div key={s.status} className="card signature-stat signature-metric-stack flex items-center justify-between gap-2 p-3">
              <StatusBadge status={s.status} size="sm" />
              <p className="signature-value text-xl font-semibold text-ink tabular-nums">{s.count}</p>
            </div>
          ))}
        </div>
      )}

      {(readySoon.length > 0 || byWorkshop.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Ready soon — est. ready within 3 days, overdue in red */}
          {readySoon.length > 0 && (
            <div className="card p-4">
              <h3 className="text-xs font-semibold uppercase tracking-label text-neutral-400">
                Overdue &amp; due soon
              </h3>
              <ul className="mt-2 divide-y divide-neutral-100">
                {readySoon.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-ink">{j.vehicleNumber}</span>
                      <span className="ml-2 text-xs text-neutral-400">{j.workshopName}</span>
                    </span>
                    {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string */}
                    <span
                      suppressHydrationWarning
                      className={`shrink-0 text-xs font-medium ${isOverdue(j.estimatedReadyAt) ? 'text-[var(--status-danger-fg)]' : 'text-neutral-600'}`}
                    >
                      {formatReadyDate(j.estimatedReadyAt)}
                      {isOverdue(j.estimatedReadyAt) && ' · overdue'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Per-workshop load — active count + avg days in */}
          {byWorkshop.length > 0 && (
            <div className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-label text-neutral-500">Busiest workshop groups</h3>
                {workshops.length > 5 && (
                  <button type="button" aria-expanded={showAll} aria-controls="workshop-load-list" onClick={() => setShowAll(!showAll)} className="interactive min-h-9 rounded-md px-2 text-xs font-semibold text-ink underline underline-offset-4">
                    {showAll ? 'Show busiest five' : `View all ${workshops.length} workshop groups`}
                  </button>
                )}
              </div>
              <ul id="workshop-load-list" className={`mt-2 divide-y divide-[var(--color-warm-border)] ${showAll ? 'max-h-72 overflow-y-auto' : ''}`}>
                {visibleWorkshops.map((w) => (
                  <li
                    key={w.workshopName}
                    className="flex items-center gap-2 py-2 text-xs text-neutral-600"
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink" title={w.workshopName}>{w.workshopName}</span>
                    <span className="shrink-0 tabular-nums">{w.active} active</span>
                    <span aria-hidden>·</span>
                    <span className={`shrink-0 tabular-nums ${w.avgDays >= 7 ? 'text-[var(--status-danger-fg)] font-medium' : w.avgDays >= 3 ? 'text-[var(--status-warning-fg)]' : ''}`}>
                      {w.avgDays}d avg
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
