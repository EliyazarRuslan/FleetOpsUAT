'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fmtDate } from '@/lib/format/date';
import { fmtCount } from '@/lib/format/number';
import Pagination from '@/components/ui/Pagination';
import QueryState from '@/components/ui/QueryState';
import SearchNoMatches from '@/components/ui/SearchNoMatches';
import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, TruncCell } from '@/components/ui/table';
import { displayPerson } from '@/lib/format/person';
import FleetDataTable, { type DataColumn } from '../table/FleetDataTable';
import DataTableToolbar from '../table/DataTableToolbar';
import { useTableUrl } from '../table/useTableUrl';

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
  meta?: { total: number; page?: number; pageSize?: number; pageCount?: number };
}

/** Rows per page — the API pages (and sorts) the whole log, so nothing is silently capped. */
const MOVEMENT_PAGE_SIZE = 50;
/** Mirrors MOVEMENT_SORT_KEYS in /api/fleet/movement-history/paging. */
const SORT_KEYS = ['vehicleNumber', 'movement', 'customer', 'date', 'actor'] as const;

interface VehicleMovementHistoryTabProps {
  /** When set, plates become buttons that open that vehicle's history. */
  onSelectVehicle?: (vehicleNumber: string) => void;
}

function PlateLabel({ plate, onSelect }: { plate: string | null; onSelect?: (plate: string) => void }) {
  if (!plate) return <p className="text-decor">—</p>;
  if (!onSelect) return <p className="whitespace-nowrap font-semibold tabular-nums text-ink">{plate}</p>;
  return (
    <button type="button" onClick={() => onSelect(plate)} className="whitespace-nowrap font-semibold tabular-nums text-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ink">
      {plate}
    </button>
  );
}

function movementColumns(onSelect?: (plate: string) => void): DataColumn<MovementRow>[] {
  return [
    {
      key: 'vehicle', label: 'Vehicle', sortKey: 'vehicleNumber', className: PLATE_COL,
      cell: (r) => (
        <>
          <PlateLabel plate={r.vehicleNumber} onSelect={onSelect} />
          <TruncCell text={r.vehicleModel} className="max-w-[8rem] text-xs text-neutral-500 xl:max-w-[12rem]" />
        </>
      ),
    },
    {
      key: 'movement', label: 'Movement', sortKey: 'movement', cellClassName: 'whitespace-nowrap',
      cell: (r) => (
        <>
          <StatusBadge status={r.movement} size="sm" />
          {r.active && <span className="mt-0.5 block text-xs text-neutral-500 xl:ml-1.5 xl:mt-0 xl:inline">Active</span>}
        </>
      ),
    },
    { key: 'customer', label: 'Customer', sortKey: 'customer', cell: (r) => <TruncCell text={r.customer} className="max-w-[10rem] xl:max-w-[16rem]" /> },
    { key: 'date', label: 'Date', sortKey: 'date', cellClassName: 'whitespace-nowrap tabular-nums text-neutral-600', cell: (r) => fmtDate(r.date) },
    { key: 'actor', label: 'By', sortKey: 'actor', cellClassName: 'text-neutral-600', cell: (r) => <TruncCell text={displayPerson(r.actor)} className="max-w-[9rem] xl:max-w-[16rem]" /> },
  ];
}

function useMovements(q: string, sortKey: string, dir: string, page: number) {
  return useQuery<MovementResponse>({
    queryKey: ['movement-history', q, sortKey, dir, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(MOVEMENT_PAGE_SIZE) });
      if (q) params.set('q', q);
      if (sortKey) params.set('sort', sortKey);
      if (sortKey) params.set('dir', dir);
      const res = await fetch(`/api/fleet/movement-history?${params}`);
      if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
      return res.json();
    },
  });
}

/** Rented-out / returned log on the shared fleet DataTable: sortable headers, server paging, search, export. */
export default function VehicleMovementHistoryTab({ onSelectVehicle }: VehicleMovementHistoryTabProps = {}) {
  const url = useTableUrl(SORT_KEYS);
  const query = useMovements(url.search.query, url.sort.key, url.sort.dir, url.page);
  const rows = query.data?.data ?? [];
  const total = query.data?.meta?.total ?? rows.length;
  // Default order is newest first; show that on the Date header until the user picks a sort.
  const sort = url.sort.key ? url.sort : { key: 'date', dir: 'desc' as const };

  return (
    <>
      <DataTableToolbar
        search={{ value: url.search.input, onChange: url.search.onChange, onClear: url.search.clear, placeholder: 'Search plate or customer…', label: 'Search plate or customer' }}
        count={query.data ? fmtCount(total, 'movement') : undefined}
        exportItem={{ type: 'fleet-movement-history', label: 'Vehicle movements', path: '/api/fleet/export/movement-history', params: { q: url.search.query, sort: url.sort.key, dir: url.sort.key ? url.sort.dir : '' } }}
        loadedCount={rows.length}
        exportRows={query.data ? total : undefined}
      />
      <QueryState
        query={query}
        what="movements"
        bare
        isEmpty={rows.length === 0 && !url.search.query}
        empty={{ title: 'No movement records', description: 'Vehicle returns and rentals will appear here.' }}
      >
        {rows.length === 0 ? (
          <div className="p-4"><SearchNoMatches noun="movements" query={url.search.input} onClear={url.search.clear} /></div>
        ) : (
          <>
            <FleetDataTable columns={movementColumns(onSelectVehicle)} rows={rows} rowKey={(r) => r.id} ariaLabel="Vehicle movements" sort={sort} onSort={url.onSort} showOnPhones />
            <Pagination page={query.data?.meta?.page ?? url.page} pageCount={query.data?.meta?.pageCount ?? 1} pageSize={MOVEMENT_PAGE_SIZE} total={total} noun="movement" onPage={url.setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}
