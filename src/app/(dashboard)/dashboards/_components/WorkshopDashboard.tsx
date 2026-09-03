'use client';

import { useQuery } from '@tanstack/react-query';
import { StatTile } from '@/components/charts';
import EmptyState from '@/components/ui/EmptyState';
import { useDashboardFilters } from './FilterContext';
import SectionHeader from './SectionHeader';
import { LoadSection, UpcomingSection, VehiclesSection, WorkshopError, WorkshopSkeleton } from './WorkshopSections';
import {
  buildCceRows,
  buildWorkshopItems,
  fetchSummary,
  isSummaryEmpty,
  rangeCaption,
  sortByWorkflow,
  STATUS_ACCENT,
  type ApiResponse,
  type SummaryData,
} from './workshop.helpers';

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

  if (isLoading) {
    return <WorkshopSkeleton />;
  }

  if (isError || !data?.success || !data.data) {
    return (
      <WorkshopError
        message={data?.error ?? 'The request failed. Check the connection and try again.'}
        onRetry={() => refetch()}
      />
    );
  }

  const summary = data.data;
  const statuses = sortByWorkflow(summary.byStatus);

  if (isSummaryEmpty(summary)) {
    return (
      <EmptyState
        title="No active workshop jobs"
        description="Nothing is in the workshop right now."
      />
    );
  }

  const cceRows = buildCceRows(summary.byCce);
  const workshopItems = buildWorkshopItems(summary.byWorkshop);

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
              className="rounded-full border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2.5 py-1 text-3xs font-semibold uppercase tracking-label text-neutral-500"
            >
              {rangeCaption(filters)}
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

      <LoadSection cceRows={cceRows} workshopItems={workshopItems} />
      <VehiclesSection byVehicle={summary.byVehicle} />
      <UpcomingSection readySoon={summary.readySoon} nextJobs={summary.nextJobs} />
    </div>
  );
}
