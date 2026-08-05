'use client';

import { useQuery } from '@tanstack/react-query';
import { Leaderboard, BarList, StatTile } from '@/components/charts';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { useDashboardFilters } from './FilterContext';
import Panel from './Panel';
import SectionHeader from './SectionHeader';
import { agingClass, AGING_STALE_DAYS } from '../../_lib/agingClass';

/* ----------------------------------------------------------------------------
 * WorkshopDashboard — Module J Wave 2.
 *
 * A richer composition of the workshop summary band (NOT a clone of
 * WorkshopSummary): repair-status mix, a CCE-owner leaderboard, per-workshop
 * load bars, a longest-waiting vehicle table, and dual ready-soon / next-job
 * rails. Day-counts use the shared `agingClass` scale (warning ≥3d, danger ≥7d)
 * so a stalled vehicle reads the same on every surface.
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

/** Status → StatTile accent. Anything unmapped stays neutral charcoal. */
const STATUS_ACCENT: Record<string, 'charcoal' | 'amber' | 'green' | 'red'> = {
  CHECK_IN: 'charcoal',
  PENDING: 'amber',
  ONGOING: 'charcoal',
  ADDITIONAL_QUOTE: 'red',
  COMPLETED: 'green',
};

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
          className="rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-charcoal transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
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
      <EmptyState
        title="No active workshop jobs"
        description="Nothing is in the workshop right now."
      />
    );
  }

  const cceRows = byCce.map((c) => ({
    name: c.cce,
    value: c.active,
    sub: `avg ${c.avgDays}d in`,
    tone: c.avgDays >= AGING_STALE_DAYS ? 'color-mix(in srgb, var(--color-danger) 85%, transparent)' : undefined,
  }));

  const workshopItems = byWorkshop.map((w) => ({
    label: w.workshopName,
    count: w.active,
  }));

  return (
    <div className="space-y-8 bg-[var(--color-muted-bg)] p-4 md:p-6">
      {/* ── Hero band — eyebrow header + status-mix KPI tiles ───────────── */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow="Workshop"
          title="Repair Pipeline"
          action={
            <span
              suppressHydrationWarning
              className="rounded-full border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-label text-neutral-500"
            >
              {rangeCaption}
            </span>
          }
        />
        {statuses.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {statuses.map((s) => (
              <StatTile
                key={s.status}
                label={s.status.replace(/_/g, ' ')}
                value={s.count}
                accent={STATUS_ACCENT[s.status] ?? 'charcoal'}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── Editorial split: CCE leaderboard (wide) + workshop load ─────── */}
      {(cceRows.length > 0 || workshopItems.length > 0) && (
        <section className="space-y-3">
          <SectionHeader eyebrow="Load" title="CCE & Workshop Throughput" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            {cceRows.length > 0 && (
              <Panel
                title="Load by CCE"
                hint="active jobs · red = stalled avg"
                titleId="dash-ws-cce"
                className="lg:col-span-3"
              >
                <Leaderboard rows={cceRows} valueLabel="jobs" />
              </Panel>
            )}

            {workshopItems.length > 0 && (
              <Panel title="By workshop" hint="active" titleId="dash-ws-load" className="lg:col-span-2">
                <BarList items={workshopItems} valueFormat={(n) => `${n} active`} />
              </Panel>
            )}
          </div>
        </section>
      )}

      {/* ── Longest-waiting vehicle table ───────────────────────────────── */}
      {byVehicle.length > 0 && (
        <section className="space-y-3" aria-label="Vehicles in workshop">
          <SectionHeader
            eyebrow="Backlog"
            title="Vehicles in Workshop"
            action={<span className="text-[10px] text-neutral-400">longest waiting first</span>}
          />
          <div className="card overflow-hidden">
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
                    className="transition-colors hover:bg-[var(--color-muted-bg)]"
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
                    <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${agingClass(v.daysIn)}`}>
                      {v.daysIn}d
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {v.estimatedReadyAt ? (
                        <span
                          suppressHydrationWarning
                          className={`tabular-nums ${isOverdue(v.estimatedReadyAt) ? 'font-medium text-danger' : 'text-neutral-600'}`}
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
          </div>
        </section>
      )}

      {/* ── Ready-soon + next-jobs rails ────────────────────────────────── */}
      {(readySoon.length > 0 || nextJobs.length > 0) && (
        <section className="space-y-3">
          <SectionHeader eyebrow="Upcoming" title="Ready Soon & Next Jobs" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {readySoon.length > 0 && (
            <Panel title="Ready soon" hint="within 3 days" titleId="dash-ws-ready">
              <ul className="divide-y divide-neutral-100" role="list">
                {readySoon.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-charcoal">{j.vehicleNumber}</span>
                      <span className="ml-2 text-xs text-neutral-400">{j.workshopName}</span>
                    </span>
                    <span
                      suppressHydrationWarning
                      className={`shrink-0 text-xs font-medium tabular-nums ${isOverdue(j.estimatedReadyAt) ? 'text-danger' : 'text-neutral-600'}`}
                    >
                      {formatReadyDate(j.estimatedReadyAt)}
                      {isOverdue(j.estimatedReadyAt) && ' · overdue'}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {nextJobs.length > 0 && (
            <Panel title="Next workshop jobs" hint={`${nextJobs.length} planned`} titleId="dash-ws-next">
              <ul className="divide-y divide-neutral-100" role="list">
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
                        className={`shrink-0 text-xs font-medium tabular-nums ${isOverdue(n.estimatedReadyAt) ? 'text-danger' : 'text-neutral-600'}`}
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
            </Panel>
          )}
          </div>
        </section>
      )}
    </div>
  );
}
