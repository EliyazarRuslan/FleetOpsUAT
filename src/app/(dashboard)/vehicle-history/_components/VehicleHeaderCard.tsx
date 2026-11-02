'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import RecordHeader from '@/components/ui/record/RecordHeader';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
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
 * A fact with no value reads as an em dash (spoken "Not recorded").
 */
export default function VehicleHeaderCard({ vehicleNumber, summary, loading, actions }: VehicleHeaderCardProps) {
  const vehicle = summary?.vehicle ?? null;
  const facts: [string, string | null | undefined][] = [['Model', vehicle?.model], ['Customer', vehicle?.company], ['CCE', vehicle?.cceOwner]];

  return (
    <section className="card overflow-hidden">
      <div className="px-5 py-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <RecordHeader
              density="page"
              eyebrow="Vehicle"
              title={vehicleNumber}
              titleAs="h2"
              badges={vehicle?.status ? <StatusBadge status={vehicle.status} /> : undefined}
            />

            {loading ? (
              <Skeleton className="mt-2 h-3 w-56" />
            ) : vehicle ? (
              <RecordFieldGrid cols={3} className="mt-3 gap-x-6">
                {facts.map(([label, value]) => <RecordField key={label} label={label} value={value} density="dialog" />)}
              </RecordFieldGrid>
            ) : (
              <p className="mt-2 text-sm text-neutral-500">
                Not in the fleet register — showing history recorded against this number.
              </p>
            )}
          </div>

          {actions && <div className="w-full shrink-0 sm:w-72">{actions}</div>}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-t border-[var(--color-warm-border)] px-5 py-2 text-xs text-neutral-500">
        {loading ? (
          <Skeleton className="h-3 w-40" />
        ) : (
          <>
            <span>
              <span className="text-tabular font-semibold text-ink">{summary?.totalEvents ?? 0}</span> events reported by summary{summary?.failedSources?.length ? ' · incomplete' : ''}
            </span>
            {summary?.firstEventAt && <span>since {formatDay(summary.firstEventAt)}</span>}
          </>
        )}
      </div>
    </section>
  );
}
