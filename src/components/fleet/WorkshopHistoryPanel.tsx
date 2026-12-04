'use client';

import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import { formatCurrency, formatDate } from '@/lib/utils';

interface WorkshopHistoryRow {
  id: string;
  workshopName: string;
  workOrderNumber: string | null;
  repairType: string;
  status: string;
  quotationAmount: number | null;
  quotationStatus: string | null;
  estimatedReadyAt: string | null;
  checkedInAt: string;
  completedAt: string | null;
  mileageIn: number | null;
  mileageOut: number | null;
  /** workshop_jobs rows folded into this visit (older API responses omit it). */
  rowIds?: string[];
}

const TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  COMPLETED: 'success',
  CHECK_IN: 'warning',
  PENDING: 'warning',
  ONGOING: 'warning',
  ADDITIONAL_QUOTE: 'warning',
  CANCELLED: 'neutral',
};

function MergedRows({ count }: { count: number }) {
  if (count < 1) return null;
  return <span>Includes {count} earlier {count === 1 ? 'update' : 'updates'}</span>;
}

/** All workshop visits for a vehicle (newest first). A vehicle may pass through
 *  several workshops over time — this is the per-vehicle history view. The API
 *  returns one entry per visit; rows left open by repeated edits are folded in. */
export default function WorkshopHistoryPanel({ vehicleNumber }: { vehicleNumber: string }) {
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: WorkshopHistoryRow[] }>({
    queryKey: ['workshop-history', vehicleNumber],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/${encodeURIComponent(vehicleNumber)}/workshop-history`);
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
    enabled: !!vehicleNumber,
  });

  const rows = data?.data ?? [];

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-xs font-semibold text-ink">Workshop history</h4>
        {rows.length > 0 && <span className="text-xs text-neutral-400">{rows.length} visit{rows.length !== 1 ? 's' : ''}</span>}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-4"><Spinner size="sm" /></div>
      ) : isError ? (
        <p className="text-xs text-[var(--status-danger-fg)]">Failed to load history</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-neutral-400">No workshop visits recorded.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((j) => {
            const active = j.status !== 'COMPLETED' && j.status !== 'CANCELLED';
            return (
              <li
                key={j.id}
                // flat-allow: only callers are the workshop drawer/workspace (unswept; portaled outside any flat root), so the card look stays
                className={`rounded-lg border p-2.5 ${active ? 'border-[var(--color-primary)]/40 bg-[var(--color-primary-50)]' : 'border-neutral-200 bg-surface-raised'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-ink">{j.workshopName}</span>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-neutral-500">
                      <span>{j.repairType?.replace(/_/g, ' ')}</span>
                      {j.workOrderNumber && <span>WO #{j.workOrderNumber}</span>}
                      {j.quotationAmount != null && <span>{formatCurrency(j.quotationAmount)}</span>}
                    </div>
                  </div>
                  <StatusBadge tone={TONE[j.status] ?? 'neutral'} size="sm">
                    {j.status.replace(/_/g, ' ')}
                  </StatusBadge>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-neutral-400">
                  <span>In: {formatDate(j.checkedInAt)}</span>
                  {j.completedAt ? (
                    <span>Out: {formatDate(j.completedAt)}</span>
                  ) : j.estimatedReadyAt ? (
                    <span>Est. ready: {formatDate(j.estimatedReadyAt)}</span>
                  ) : null}
                  <MergedRows count={(j.rowIds?.length ?? 1) - 1} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
