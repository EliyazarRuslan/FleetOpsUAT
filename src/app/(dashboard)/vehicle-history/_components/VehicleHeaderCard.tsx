'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDay } from '../_lib/format';
import type { VehicleHistorySummary } from '../_lib/types';

interface VehicleHeaderCardProps {
  vehicleNumber: string;
  summary: VehicleHistorySummary | null;
  loading: boolean;
  /** Rendered on the right of the band — the plate search for the next lookup. */
  actions?: React.ReactNode;
}

/**
 * Identity band for the selected plate. A plate with events but no fleet
 * record still gets a header — just the number, no invented detail.
 */
export default function VehicleHeaderCard({ vehicleNumber, summary, loading, actions }: VehicleHeaderCardProps) {
  const vehicle = summary?.vehicle ?? null;
  const facts = [vehicle?.model, vehicle?.company, vehicle?.cceOwner && `CCE ${vehicle.cceOwner}`].filter(Boolean);

  return (
    <section className="card overflow-hidden">
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
              Vehicle
            </p>

            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <h1 className="text-tabular text-3xl font-semibold tracking-tight text-charcoal">{vehicleNumber}</h1>
              {vehicle?.status && <StatusBadge status={vehicle.status} />}
            </div>

            {loading ? (
              <Skeleton className="mt-2 h-3 w-56" />
            ) : facts.length > 0 ? (
              <p className="mt-2 text-sm text-neutral-600">{facts.join(' · ')}</p>
            ) : (
              <p className="mt-2 text-sm text-neutral-500">
                Not in the fleet register — showing history recorded against this number.
              </p>
            )}
          </div>

          {actions && <div className="w-full shrink-0 sm:w-72">{actions}</div>}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 px-5 py-3 text-xs text-neutral-500">
        {loading ? (
          <Skeleton className="h-3 w-40" />
        ) : (
          <>
            <span>
              <span className="text-tabular font-semibold text-charcoal">{summary?.totalEvents ?? 0}</span> events on record
            </span>
            {summary?.firstEventAt && <span>since {formatDay(summary.firstEventAt)}</span>}
          </>
        )}
      </div>
    </section>
  );
}
