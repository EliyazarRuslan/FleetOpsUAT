'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { availabilityStatusTone } from '@/lib/availabilityStatus';
import { displayText } from './helpers';

interface StandbyRow {
  id: number;
  vehicleNo: string;
  source: string | null;
  addedBy: string | null;
  createdAt: string;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  location: string | null;
  currentTab: string | null;
}

const TAB_LABEL: Record<string, string> = {
  pool: 'Replacement Pool',
  CLOSE_RENTAL: 'Close Rental',
  AVAILABLE: 'Available / ST / TD / Workshop',
  LOUST: 'LOUST',
  LONG_TERM: 'Long Term',
};

/**
 * Standby Vehicle — a shared view-only list of vehicles flagged via the
 * "Standby Veh" button on the other tabs. Vehicles stay in their own
 * register; "Clear" empties the whole list so a fresh selection can start.
 */
export default function StandbyVehicleTab() {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: StandbyRow[] }>({
    queryKey: ['standby-vehicles'],
    queryFn: async () => {
      const res = await fetch('/api/standby-vehicles');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
  });

  const clear = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/standby-vehicles', { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Clear failed');
      return json.data as { cleared: number };
    },
    onSuccess: (d) => {
      toast.success(`Standby list cleared (${d.cleared} vehicle${d.cleared === 1 ? '' : 's'})`);
      queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rows = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-neutral-500">
          {isLoading ? '—' : `${rows.length} vehicle${rows.length === 1 ? '' : 's'} on standby`} · vehicles stay in
          their own tab; this is a shared view
        </span>
        <Button
          variant="secondary"
          size="md"
          disabled={clear.isPending || rows.length === 0}
          onClick={() => {
            if (window.confirm('Clear the whole Standby Vehicle list? Vehicles stay in their own tabs.')) {
              clear.mutate();
            }
          }}
        >
          {clear.isPending ? 'Clearing…' : 'Clear'}
        </Button>
      </div>

      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load the standby list"
          description="Something went wrong while fetching standby vehicles."
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : isLoading ? (
        <output aria-busy className="card block space-y-3 p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-4 w-40 rounded" />
              <Skeleton className="h-4 flex-1 rounded" />
            </div>
          ))}
        </output>
      ) : rows.length === 0 ? (
        <EmptyState
          title="No standby vehicles selected"
          description='Use the "Standby Veh" button on any vehicle in the other tabs to build today&apos;s list.'
        />
      ) : (
        <div className="card overflow-hidden">
          {/* Desktop */}
          <div className="crm-list-table rt-scroll hidden md:block">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="label-th p-3 text-left">Vehicle</th>
                  <th className="label-th p-3 text-left">Model</th>
                  <th className="label-th hidden p-3 text-left xl:table-cell">Colour</th>
                  <th className="label-th p-3 text-left">Status</th>
                  <th className="label-th p-3 text-left">Current Tab</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Location</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Added By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rows.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-amber-50/30">
                    <td className="px-3 py-2.5 font-bold text-charcoal">{r.vehicleNo}</td>
                    <td className="max-w-[240px] truncate px-3 py-2.5 text-neutral-600" title={r.makeModel ?? undefined}>
                      {displayText(r.makeModel)}
                    </td>
                    <td className="hidden truncate px-3 py-2.5 text-neutral-600 xl:table-cell">{displayText(r.colour)}</td>
                    <td className="px-3 py-2.5">
                      {r.status?.trim() ? (
                        <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
                          {r.status}
                        </StatusBadge>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-neutral-600">
                      {r.currentTab ? TAB_LABEL[r.currentTab] ?? r.currentTab : '—'}
                    </td>
                    <td className="hidden truncate px-3 py-2.5 text-neutral-600 lg:table-cell">{displayText(r.location)}</td>
                    <td className="hidden truncate px-3 py-2.5 text-neutral-500 lg:table-cell">{displayText(r.addedBy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="divide-y divide-neutral-100 md:hidden">
            {rows.map((r) => (
              <div key={r.id} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-charcoal">{r.vehicleNo}</span>
                  {r.status?.trim() && (
                    <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
                      {r.status}
                    </StatusBadge>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-neutral-500">
                  {[displayText(r.makeModel), r.currentTab ? TAB_LABEL[r.currentTab] ?? r.currentTab : null]
                    .filter((v) => v && v !== '—')
                    .join(' · ') || '—'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
