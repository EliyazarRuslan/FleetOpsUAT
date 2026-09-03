'use client';

import { Leaderboard, BarList } from '@/components/charts';
import StatusBadge from '@/components/ui/StatusBadge';
import Panel from './Panel';
import SectionHeader from './SectionHeader';
import { agingClass } from '../../_lib/agingClass';
import {
  formatReadyDate,
  isOverdue,
  type CceRow,
  type NextJob,
  type ReadySoonJob,
  type VehicleLoad,
} from './workshop.helpers';

/* ----------------------------------------------------------------------------
 * WorkshopDashboard — render sections. Each section owns its own empty guard
 * so the dashboard body only composes.
 * -------------------------------------------------------------------------- */

export function WorkshopSkeleton() {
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

export function WorkshopError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-3 p-10 text-center" role="alert">
      <p className="text-sm font-semibold text-charcoal">Couldn&apos;t load the workshop summary</p>
      <p className="max-w-sm text-xs text-neutral-500">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-charcoal transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
      >
        Retry
      </button>
    </div>
  );
}

/** Estimated-ready date, flagged when already past. */
function ReadyDate({ iso, className }: { iso: string; className: string }) {
  return (
    <span
      suppressHydrationWarning
      className={`${className} ${isOverdue(iso) ? 'text-danger' : 'text-neutral-600'}`}
    >
      {formatReadyDate(iso)}
      {isOverdue(iso) && ' · overdue'}
    </span>
  );
}

/* ── Editorial split: CCE leaderboard (wide) + workshop load ─────────────── */
export function LoadSection({ cceRows, workshopItems }: { cceRows: CceRow[]; workshopItems: { label: string; count: number }[] }) {
  if (cceRows.length === 0 && workshopItems.length === 0) return null;
  return (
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
  );
}

/* ── Longest-waiting vehicle table ───────────────────────────────────────── */
export function VehiclesSection({ byVehicle }: { byVehicle: VehicleLoad[] }) {
  if (byVehicle.length === 0) return null;
  return (
    <section className="space-y-3" aria-label="Vehicles in workshop">
      <SectionHeader
        eyebrow="Backlog"
        title="Vehicles in Workshop"
        action={<span className="text-3xs text-neutral-400">longest waiting first</span>}
      />
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
          <thead>
            <tr className="text-3xs uppercase tracking-label text-neutral-400">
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
  );
}

/* ── Ready-soon + next-jobs rails ────────────────────────────────────────── */
export function UpcomingSection({ readySoon, nextJobs }: { readySoon: ReadySoonJob[]; nextJobs: NextJob[] }) {
  if (readySoon.length === 0 && nextJobs.length === 0) return null;
  return (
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
                <ReadyDate iso={j.estimatedReadyAt} className="shrink-0 text-xs font-medium tabular-nums" />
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
                  <ReadyDate iso={n.estimatedReadyAt} className="shrink-0 text-xs font-medium tabular-nums" />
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
  );
}
