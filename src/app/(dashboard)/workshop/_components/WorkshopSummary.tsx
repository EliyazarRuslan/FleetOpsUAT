'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import StatStrip from '@/components/ui/stat/StatStrip';
import { fmtDate } from '@/lib/format/date';
import { statusLabel } from '@/lib/status/statusTone';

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
    return <StatStrip loading items={STATUS_ORDER.map((status) => ({ label: statusLabel(status), value: 0 }))} />;
  }

  const { byStatus, byWorkshop, readySoon } = data.data;
  const statuses = sortByWorkflow(byStatus);
  const workshops = [...byWorkshop].sort((a, b) => b.active - a.active || a.workshopName.localeCompare(b.workshopName));
  const visibleWorkshops = showAll ? workshops : workshops.slice(0, 5);

  return (
    <div className="space-y-3">
      {/* Status mix — one stat card per non-cancelled status */}
      <StatStrip items={statuses.map((s) => ({ key: s.status, label: statusLabel(s.status), value: s.count }))} />

      {(readySoon.length > 0 || byWorkshop.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Ready soon — est. ready within 3 days, overdue in red */}
          {readySoon.length > 0 && (
            <div className="card p-4">
              <h3 className="section-title">
                Overdue &amp; due soon
              </h3>
              <ul className="mt-2 divide-y divide-neutral-100">
                {readySoon.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="whitespace-nowrap font-semibold tabular-nums text-charcoal">{j.vehicleNumber}</span>
                      <span className="ml-2 text-xs text-neutral-500" title={j.workshopName}>{j.workshopName}</span>
                    </span>
                    {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- overdue check against the current time on a server-provided ISO string */}
                    <span
                      suppressHydrationWarning
                      className={`shrink-0 whitespace-nowrap text-xs font-medium tabular-nums ${isOverdue(j.estimatedReadyAt) ? 'text-[var(--color-danger)]' : 'text-neutral-600'}`}
                    >
                      {fmtDate(j.estimatedReadyAt)}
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
                <h3 className="section-title">Busiest workshop groups</h3>
                {workshops.length > 5 && (
                  <button type="button" aria-expanded={showAll} aria-controls="workshop-load-list" onClick={() => setShowAll(!showAll)} className="interactive min-h-9 rounded-md px-2 text-xs font-semibold text-charcoal underline underline-offset-4">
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
                    <span className="min-w-0 flex-1 truncate font-semibold text-charcoal" title={w.workshopName}>{w.workshopName}</span>
                    <span className="shrink-0 tabular-nums">{w.active} active</span>
                    <span aria-hidden>·</span>
                    <span className={`shrink-0 tabular-nums ${w.avgDays >= 7 ? 'text-[var(--color-danger)] font-medium' : w.avgDays >= 3 ? 'text-[var(--color-warning)]' : ''}`}>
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
