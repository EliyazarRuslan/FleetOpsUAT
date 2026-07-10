'use client';

import { useQuery } from '@tanstack/react-query';
import { Leaderboard, BarList } from '@/components/charts';
import StatusBadge from '@/components/ui/StatusBadge';
import { useDashboardFilters } from './FilterContext';

/* ----------------------------------------------------------------------------
 * WorkshopDashboard — Module J Wave 2.
 *
 * A richer composition of the workshop summary band (NOT a clone of
 * WorkshopSummary): repair-status mix, a CCE-owner leaderboard, per-workshop
 * load bars, a longest-waiting vehicle table, and dual ready-soon / next-job
 * rails. Day-counts inherit WorkshopSummary's age colouring (amber ≥3d, red
 * ≥7d) so a stalled vehicle reads the same on both surfaces.
 *
 * Data: GET /api/workshop/summary → ApiResponse<SummaryData>. The payload is
 * largely point-in-time, so the dashboard filter context is read for
 * consistency but only the date range is reflected (as a caption).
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

interface CceLoad {
  cce: string;
  active: number;
  avgDays: number;
}

interface VehicleLoad {
  vehicleNumber: string;
  model: string;
  status: string;
  repairType: string;
  daysIn: number;
  estimatedReadyAt: string | null;
  nextWorkshopJob: string | null;
}

interface NextJob {
  vehicleNumber: string;
  nextWorkshopJob: string;
  estimatedReadyAt: string | null;
}

interface SummaryData {
  byStatus: StatusCount[];
  byWorkshop: WorkshopLoad[];
  readySoon: ReadySoonJob[];
  byCce: CceLoad[];
  byVehicle: VehicleLoad[];
  nextJobs: NextJob[];
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/** Canonical workflow order for the status mix row. */
const STATUS_ORDER = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED'];

/** Age thresholds shared with WorkshopSummary's day colouring. */
const STALE_DAYS = 7;
const WARN_DAYS = 3;

function sortByWorkflow(byStatus: StatusCount[]): StatusCount[] {
  return [...byStatus].sort((a, b) => {
    const ai = STATUS_ORDER.indexOf(a.status);
    const bi = STATUS_ORDER.indexOf(b.status);
    return (ai === -1 ? STATUS_ORDER.length : ai) - (bi === -1 ? STATUS_ORDER.length : bi);
  });
}

const formatReadyDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });

const isOverdue = (iso: string) => new Date(iso).getTime() < Date.now();

/** Tailwind text class for a day count, matching WorkshopSummary's scale. */
function ageClass(days: number): string {
  if (days >= STALE_DAYS) return 'text-red-600 font-semibold';
  if (days >= WARN_DAYS) return 'text-amber-600 font-medium';
  return 'text-neutral-600';
}

const PANEL_HEADING =
  'text-[11px] font-semibold uppercase tracking-label text-neutral-500';

function fetchSummary(): Promise<ApiResponse<SummaryData>> {
  return fetch('/api/workshop/summary').then((res) => {
    if (!res.ok) throw new Error(`Failed to load workshop summary (${res.status})`);
    return res.json();
  });
}

export default function WorkshopDashboard() {
  // Read the shared filters for consistency. The summary is point-in-time, so
  // only the date window is surfaced (as a caption) — no refetch keying.
  const { filters } = useDashboardFilters();

  const { data, isLoading, isError, refetch } = useQuery<ApiResponse<SummaryData>>({
    queryKey: ['dash-workshop'],
    queryFn: fetchSummary,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const rangeCaption =
    filters.from && filters.to ? `${filters.from} → ${filters.to}` : 'Live · point-in-time';

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading workshop dashboard…</span>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="card p-4">
              <div className="h-3 w-16 animate-pulse rounded bg-neutral-100" />
              <div className="mt-2 h-7 w-10 animate-pulse rounded bg-neutral-100" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card h-48 animate-pulse bg-neutral-50/60" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data?.success || !data.data) {
    return (
      <div className="card flex flex-col items-center gap-3 p-10 text-center" role="alert">
        <p className="text-sm font-semibold text-charcoal">Couldn&apos;t load the workshop summary</p>
        <p className="max-w-sm text-xs text-neutral-500">
          {data?.error ?? 'The request failed. Check the connection and try again.'}
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-charcoal transition-colors hover:border-amber-400 hover:bg-[#FCFAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          Retry
        </button>
      </div>
    );
  }

  const { byStatus, byWorkshop, readySoon, byCce, byVehicle, nextJobs } = data.data;
  const statuses = sortByWorkflow(byStatus);

  const isEmpty =
    statuses.length === 0 &&
    byWorkshop.length === 0 &&
    byCce.length === 0 &&
    byVehicle.length === 0 &&
    readySoon.length === 0 &&
    nextJobs.length === 0;

  if (isEmpty) {
    return (
      <div className="card flex flex-col items-center gap-2 p-12 text-center">
        <p className="text-sm font-semibold text-charcoal">No active workshop jobs</p>
        <p className="text-xs text-neutral-500">Nothing is in the workshop right now.</p>
      </div>
    );
  }

  const cceRows = byCce.map((c) => ({
    name: c.cce,
    value: c.active,
    sub: `avg ${c.avgDays}d in`,
    tone: c.avgDays >= STALE_DAYS ? 'rgb(220 38 38 / 0.85)' : undefined,
  }));

  const workshopItems = byWorkshop.map((w) => ({
    label: w.workshopName,
    count: w.active,
  }));

  return (
    <div className="space-y-5">
      {/* ── Header band — title + range caption ─────────────────────────── */}
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-charcoal">Workshop</h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            Repair pipeline, throughput, and the vehicles waiting longest.
          </p>
        </div>
        <span
          suppressHydrationWarning
          className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-label text-neutral-500"
        >
          {rangeCaption}
        </span>
      </header>

      {/* ── Status mix — one stat card per non-cancelled status ─────────── */}
      {statuses.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {statuses.map((s) => (
            <div key={s.status} className="card p-4">
              <StatusBadge status={s.status} size="sm" />
              <p className="mt-2 text-2xl font-semibold tabular-nums text-charcoal">{s.count}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── Editorial split: CCE leaderboard (wide) + workshop load ─────── */}
      {(cceRows.length > 0 || workshopItems.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {cceRows.length > 0 && (
            <section className="card p-5 lg:col-span-3" aria-labelledby="dash-ws-cce">
              <div className="flex items-baseline justify-between">
                <h3 id="dash-ws-cce" className={PANEL_HEADING}>
                  Load by CCE
                </h3>
                <span className="text-[10px] text-neutral-400">active jobs · red = stalled avg</span>
              </div>
              <div className="mt-4">
                <Leaderboard rows={cceRows} valueLabel="jobs" />
              </div>
            </section>
          )}

          {workshopItems.length > 0 && (
            <section className="card p-5 lg:col-span-2" aria-labelledby="dash-ws-load">
              <div className="flex items-baseline justify-between">
                <h3 id="dash-ws-load" className={PANEL_HEADING}>
                  By workshop
                </h3>
                <span className="text-[10px] text-neutral-400">active</span>
              </div>
              <div className="mt-4">
                <BarList items={workshopItems} valueFormat={(n) => `${n} active`} />
              </div>
            </section>
          )}
        </div>
      )}

      {/* ── Longest-waiting vehicle table ───────────────────────────────── */}
      {byVehicle.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="dash-ws-vehicles">
          <div className="flex items-baseline justify-between border-b border-neutral-100 px-5 py-3.5">
            <h3 id="dash-ws-vehicles" className={PANEL_HEADING}>
              Vehicles in workshop
            </h3>
            <span className="text-[10px] text-neutral-400">longest waiting first</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-label text-neutral-400">
                  <th scope="col" className="px-5 py-2.5 font-semibold">Vehicle</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Model</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Repair</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Days in</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Est. ready</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Next job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {byVehicle.map((v) => (
                  <tr
                    key={`${v.vehicleNumber}-${v.repairType}-${v.estimatedReadyAt ?? 'na'}-${v.daysIn}`}
                    className="transition-colors hover:bg-[#FCFAF7]"
                  >
                    <td className="whitespace-nowrap px-5 py-2.5 font-semibold text-charcoal">
                      {v.vehicleNumber}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-neutral-600">{v.model}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={v.status} size="sm" />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-neutral-600">
                      {v.repairType.replace(/_/g, ' ')}
                    </td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${ageClass(v.daysIn)}`}>
                      {v.daysIn}d
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {v.estimatedReadyAt ? (
                        <span
                          suppressHydrationWarning
                          className={`tabular-nums ${isOverdue(v.estimatedReadyAt) ? 'font-medium text-red-600' : 'text-neutral-600'}`}
                        >
                          {formatReadyDate(v.estimatedReadyAt)}
                          {isOverdue(v.estimatedReadyAt) && ' · overdue'}
                        </span>
                      ) : (
                        <span className="text-neutral-300">—</span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-neutral-600">
                      {v.nextWorkshopJob ?? <span className="text-neutral-300">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── Ready-soon + next-jobs rails ────────────────────────────────── */}
      {(readySoon.length > 0 || nextJobs.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {readySoon.length > 0 && (
            <section className="card p-5" aria-labelledby="dash-ws-ready">
              <div className="flex items-baseline justify-between">
                <h3 id="dash-ws-ready" className={PANEL_HEADING}>
                  Ready soon
                </h3>
                <span className="text-[10px] text-neutral-400">within 3 days</span>
              </div>
              <ul className="mt-2 divide-y divide-neutral-100" role="list">
                {readySoon.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-charcoal">{j.vehicleNumber}</span>
                      <span className="ml-2 text-xs text-neutral-400">{j.workshopName}</span>
                    </span>
                    <span
                      suppressHydrationWarning
                      className={`shrink-0 text-xs font-medium tabular-nums ${isOverdue(j.estimatedReadyAt) ? 'text-red-600' : 'text-neutral-600'}`}
                    >
                      {formatReadyDate(j.estimatedReadyAt)}
                      {isOverdue(j.estimatedReadyAt) && ' · overdue'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {nextJobs.length > 0 && (
            <section className="card p-5" aria-labelledby="dash-ws-next">
              <div className="flex items-baseline justify-between">
                <h3 id="dash-ws-next" className={PANEL_HEADING}>
                  Next workshop jobs
                </h3>
                <span className="text-[10px] text-neutral-400">{nextJobs.length} planned</span>
              </div>
              <ul className="mt-2 divide-y divide-neutral-100" role="list">
                {nextJobs.map((n) => (
                  <li
                    key={`${n.vehicleNumber}-${n.nextWorkshopJob}-${n.estimatedReadyAt ?? 'na'}`}
                    className="flex items-center justify-between gap-3 py-1.5 text-sm"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-charcoal">{n.vehicleNumber}</span>
                      <span className="ml-2 text-xs text-neutral-400">{n.nextWorkshopJob}</span>
                    </span>
                    {n.estimatedReadyAt ? (
                      <span
                        suppressHydrationWarning
                        className={`shrink-0 text-xs font-medium tabular-nums ${isOverdue(n.estimatedReadyAt) ? 'text-red-600' : 'text-neutral-600'}`}
                      >
                        {formatReadyDate(n.estimatedReadyAt)}
                        {isOverdue(n.estimatedReadyAt) && ' · overdue'}
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-neutral-300">—</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
