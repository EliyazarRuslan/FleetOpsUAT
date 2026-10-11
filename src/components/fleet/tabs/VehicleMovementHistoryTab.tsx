'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fmtDate } from '@/lib/format/date';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, TD, TH, TruncCell } from '@/components/ui/table';
import { displayPerson } from '@/lib/format/person';
import { cn } from '@/lib/utils';

interface MovementRow {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  movement: 'RENTED_OUT' | 'RETURNED';
  customer: string | null;
  date: string | null;
  active: boolean;
  actor: string | null;
}

interface MovementResponse {
  success: boolean;
  data: MovementRow[];
  meta?: { total: number };
}


interface VehicleMovementHistoryTabProps {
  /** When set, plates become buttons that open that vehicle's history. */
  onSelectVehicle?: (vehicleNumber: string) => void;
}

function PlateLabel({ plate, onSelect }: { plate: string | null; onSelect?: (plate: string) => void }) {
  if (!plate) return <p className="text-neutral-400">—</p>;
  if (!onSelect) return <p className="whitespace-nowrap font-semibold tabular-nums text-charcoal">{plate}</p>;
  return (
    <button type="button" onClick={() => onSelect(plate)} className="whitespace-nowrap font-semibold tabular-nums text-charcoal underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-charcoal">
      {plate}
    </button>
  );
}

export default function VehicleMovementHistoryTab({ onSelectVehicle }: VehicleMovementHistoryTabProps = {}) {
  const [search, setSearch] = useState('');

  const { data, isLoading, isError } = useQuery<MovementResponse>({
    queryKey: ['movement-history', search],
    queryFn: async () => {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const res = await fetch(`/api/fleet/movement-history${qs}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const rows = data?.data ?? [];

  return (
    <>
      <div className="border-b border-neutral-100 px-4 py-2">
        <input
          type="text"
          aria-label="Search plate or customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search plate or customer…"
          className="h-8 w-full max-w-xs rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
        />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Spinner size="sm" /></div>
      ) : isError ? (
        <div className="p-4"><EmptyState tone="error" title="Failed to load movement history" /></div>
      ) : rows.length === 0 ? (
        <div className="p-4"><EmptyState title="No movement records" description="Vehicle returns and rentals will appear here." /></div>
      ) : (
        <div className="crm-list-table rt-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className={cn(TH, PLATE_COL)}>Vehicle</th>
                <th className={TH}>Movement</th>
                <th className={TH}>Customer</th>
                <th className={TH}>Date</th>
                <th className={TH}>By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {rows.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-amber-50/30">
                  <td className={cn(TD, PLATE_COL)}>
                    <PlateLabel plate={r.vehicleNumber} onSelect={onSelectVehicle} />
                    <TruncCell text={r.vehicleModel} className="max-w-[8rem] text-xs text-neutral-500 xl:max-w-[12rem]" />
                  </td>
                  {/* Caps below xl keep the table inside its card at a 1024px viewport. */}
                  <td className={cn(TD, 'whitespace-nowrap')}>
                    <StatusBadge status={r.movement} size="sm" />
                    {r.active && <span className="mt-0.5 block text-xs text-neutral-500 xl:ml-1.5 xl:mt-0 xl:inline">Active</span>}
                  </td>
                  <td className={cn(TD, 'text-neutral-700')}><TruncCell text={r.customer} className="max-w-[10rem] xl:max-w-[16rem]" /></td>
                  <td className={cn(TD, 'whitespace-nowrap tabular-nums text-neutral-600')}>{fmtDate(r.date)}</td>
                  <td className={cn(TD, 'text-neutral-600')}><TruncCell text={displayPerson(r.actor)} className="max-w-[9rem] xl:max-w-[16rem]" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
