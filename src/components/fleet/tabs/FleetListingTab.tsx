'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, useCallback, useMemo, type ComponentProps } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import SaveBar from '@/components/ui/SaveBar';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import SearchInput from '@/components/ui/SearchInput';
import TablePager from '@/components/ui/TablePager';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import { useDebounced } from '@/hooks/useDebounced';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useTableViews, type UseTableViewsResult } from '@/hooks/useTableViews';
import TableViewManager from '@/components/table-views/TableViewManager';
import type { ViewSort } from '@/lib/tableViews/schema';
import { fleetListingViewsConfig } from './fleetListing.columns';
import { FleetDesktopTable, FleetMobileCards, type SortDir } from './FleetListingRows';
import type { FleetResponse } from './fleetListingTypes';

const FLEET_LISTING_PAGE_SIZE = 200;

// "New Vehicle" modal fields — POST /api/fleet contract.
const FLEET_CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle No', required: true },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'model', label: 'Model' },
  { key: 'vehicleType', label: 'Vehicle Type' },
  { key: 'typeOfVehicle', label: 'Type of Vehicle' },
  { key: 'workshop', label: 'Workshop' },
  { key: 'salesman', label: 'Salesman' },
  { key: 'cceCustomer', label: 'CCE Customer' },
  { key: 'backupCce', label: 'Backup CCE' },
  { key: 'regDate', label: 'Reg Date', type: 'date' },
  { key: 'contractStartDate', label: 'Contract Start', type: 'date' },
  { key: 'contractEndDate', label: 'Contract End', type: 'date' },
  { key: 'userRemarks', label: 'User Remarks' },
];

interface FleetQueryInput {
  search: string;
  typeFilter: string;
  cce: string;
  customerFilter?: string;
  excludeCustomer?: string;
  overdueFilter: string;
  sortKey: string;
  sortDir: SortDir;
  page: number;
  limit: number;
}

/** GET /api/fleet query string — empty filters are omitted. */
function buildFleetQueryString({ search, typeFilter, cce, customerFilter, excludeCustomer, overdueFilter, sortKey, sortDir, page, limit }: FleetQueryInput): string {
  return new URLSearchParams({
    ...(search && { q: search }),
    ...(typeFilter && { type: typeFilter }),
    ...(cce && { cce }),
    ...(customerFilter && { customer: customerFilter }),
    ...(excludeCustomer && { excludeCustomer }),
    ...(overdueFilter && { overdue: overdueFilter }),
    ...(sortKey && { sort: sortKey, dir: sortDir }),
    page: String(page),
    limit: String(limit),
  }).toString();
}

interface FleetListingTabProps {
  /** Force a customer_name filter (e.g., "IDLE" for IDLE Vehicle tab). When set, hides customer search hint and forwards as `customer=` API param. */
  customerFilter?: string;
  /** Exclude rows with this exact customer_name (e.g., "IDLE" hides unassigned vehicles from the assigned-fleet listing). */
  excludeCustomer?: string;
  /** Dispatch button set: 'fleet' (Recovery + Non-Recovery) or 'idle' (Rental only). */
  dispatchMode?: 'fleet' | 'idle';
  /** Seeds the search box (the top-bar search's `/fleet?q=` deep link). A new
   *  value reseeds in place — no remount, so staged edits survive. */
  initialSearch?: string;
  /** Turns on saved views + resizable columns under this table id. Absent = classic table, no views. */
  viewsTableId?: string;
}

async function fetchFleet(queryString: string): Promise<FleetResponse> {
  const res = await fetch(`/api/fleet?${queryString}`);
  if (!res.ok) throw new Error('Failed');
  return res.json();
}

async function patchFleetRow(id: string, fields: Record<string, unknown>): Promise<void> {
  const res = await fetch('/api/fleet', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
  if (!res.ok) throw new Error('Save failed');
}

function applyFleetOptimistic(old: unknown, id: string, field: string, value: unknown): unknown {
  const data = old as FleetResponse | undefined;
  if (!data) return old;
  return { ...data, data: data.data.map((v) => v.id === id ? { ...v, [field]: value } : v) };
}

type FleetDesktopTableProps = ComponentProps<typeof FleetDesktopTable>;

interface FleetListingResultsProps extends Omit<FleetDesktopTableProps, 'vehicles'> {
  isLoading: boolean;
  isError: boolean;
  vehicles: FleetDesktopTableProps['vehicles'];
  page: number;
  meta: { total: number; totalPages: number };
  pageSize: number;
  onPage: ComponentProps<typeof TablePager>['onPage'];
}

function FleetListingResults({ isLoading, isError, vehicles, page, meta, pageSize, onPage, ...table }: FleetListingResultsProps) {
  if (isLoading) return <div className="flex items-center justify-center py-16"><Spinner size="sm" /></div>;
  if (isError) return <div className="px-4 py-8"><EmptyState tone="error" title="Failed to load fleet" /></div>;
  if (vehicles.length === 0) return <div className="px-4 py-8"><EmptyState title="No vehicles match" description="Adjust filters." /></div>;
  return (
    <>
      <FleetDesktopTable vehicles={vehicles} {...table} />

      <FleetMobileCards
        vehicles={vehicles}
        expandedId={table.expandedId}
        onExpand={table.onExpand}
        handleSave={table.handleSave}
        canEdit={table.canEdit}
        dispatchMode={table.dispatchMode}
      />

      <TablePager
        page={page}
        pageCount={meta.totalPages}
        pageSize={pageSize}
        total={meta.total}
        onPage={onPage}
      />
    </>
  );
}

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- filter/pagination/edit slices are independent (search triggers refetch, edit is local row state)
export default function FleetListingTab({ customerFilter, excludeCustomer, dispatchMode = 'fleet', initialSearch = '', viewsTableId }: FleetListingTabProps = {}) {
  // TODO: refactor to useReducer (6 useState — related filter/pagination state)
  const [search, setSearch] = useState(initialSearch);
  const [typeFilter, setTypeFilter] = useState('');
  const [cceFilter, setCceFilter] = useState('');
  const [overdueFilter, setOverdueFilter] = useState('');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const limit = FLEET_LISTING_PAGE_SIZE;
  // Reseed on a new deep-link value during render (as useDateDeepLink does).
  const [seenSeed, setSeenSeed] = useState(initialSearch);
  if (initialSearch !== seenSeed) {
    setSeenSeed(initialSearch);
    if (initialSearch) {
      setSearch(initialSearch);
      setPage(1);
    }
  }

  const editableFields = useEditableFields('fleet-listing');
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const permissions = useModulePermissions('fleet-listing');
  const { canCreate } = permissions;

  // Saved views own nothing: sort and filters stay in the state above and the
  // views read/write them through these controlled bindings.
  const viewsConfig = useMemo(() => fleetListingViewsConfig(viewsTableId ?? 'fleet-listing-off'), [viewsTableId]);
  const views = useTableViews({
    config: viewsConfig,
    permissions,
    enabled: Boolean(viewsTableId),
    sort: {
      value: sortKey ? { key: sortKey, dir: sortDir } : null,
      onChange: (next: ViewSort) => { setSortKey(next?.key ?? ''); setSortDir(next?.dir ?? 'asc'); setPage(1); },
    },
    filters: {
      value: { type: typeFilter, overdue: overdueFilter, cce: cceFilter },
      onChange: (next) => { setTypeFilter(next.type ?? ''); setOverdueFilter(next.overdue ?? ''); setCceFilter(next.cce ?? ''); setPage(1); },
    },
  });

  // Server-side text filters — debounced so typing doesn't refetch per keystroke.
  const debouncedSearch = useDebounced(search, 350);
  const debouncedCce = useDebounced(cceFilter, 350);

  const queryString = buildFleetQueryString({
    search: debouncedSearch,
    typeFilter,
    cce: debouncedCce,
    customerFilter,
    excludeCustomer,
    overdueFilter,
    sortKey,
    sortDir,
    page,
    limit,
  });

  const listKey = ['fleet-listing', debouncedSearch, typeFilter, debouncedCce, customerFilter ?? '', excludeCustomer ?? '', overdueFilter, sortKey, sortDir, page];

  const { data, isLoading, isError, refetch } = useQuery<FleetResponse>({
    queryKey: listKey,
    queryFn: () => fetchFleet(queryString),
  });

  const { stage: handleSave, save, discard, isDirty, count, saving, error } = useStagedEdits({
    queryKey: ['fleet-listing'],
    patchRow: patchFleetRow,
    applyOptimistic: applyFleetOptimistic,
  });

  useUnsavedGuard(isDirty);

  const handleSort = useCallback((key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }, [sortKey]);

  const vehicles = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 100, totalPages: 0 };
  const shownViews = viewsTableId ? views : undefined;

  return (
    <>
      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
      <FleetListingToolbar
        search={search}
        typeFilter={typeFilter}
        overdueFilter={overdueFilter}
        cceFilter={cceFilter}
        onSearch={(v) => { setSearch(v); setPage(1); }}
        onType={(v) => { setTypeFilter(v); setPage(1); }}
        onOverdue={(v) => { setOverdueFilter(v); setPage(1); }}
        onCce={(v) => { setCceFilter(v); setPage(1); }}
        onClear={() => { setSearch(''); setTypeFilter(''); setCceFilter(''); setOverdueFilter(''); setPage(1); }}
        canCreate={canCreate}
        onCreate={() => setShowCreate(true)}
        total={meta.total}
        saving={saving}
        views={shownViews}
      />

      <CreateVehicleModal
        title="New Vehicle"
        endpoint="/api/fleet"
        fields={FLEET_CREATE_FIELDS}
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => { void refetch(); }}
      />

      <FleetListingResults
        isLoading={isLoading}
        isError={isError}
        vehicles={vehicles}
        expandedId={expandedId}
        onExpand={setExpandedId}
        handleSave={handleSave}
        canEdit={canEdit}
        dispatchMode={dispatchMode}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={handleSort}
        views={shownViews}
        page={page}
        meta={meta}
        pageSize={limit}
        onPage={setPage}
      />
    </>
  );
}


/** Filters — shared toolbar anatomy (matches GenericFleetTab). */
function FleetListingToolbar({
  search,
  typeFilter,
  overdueFilter,
  cceFilter,
  onSearch,
  onType,
  onOverdue,
  onCce,
  onClear,
  canCreate,
  onCreate,
  total,
  saving,
  views,
}: {
  search: string;
  typeFilter: string;
  overdueFilter: string;
  cceFilter: string;
  onSearch: (v: string) => void;
  onType: (v: string) => void;
  onOverdue: (v: string) => void;
  onCce: (v: string) => void;
  onClear: () => void;
  canCreate: boolean;
  onCreate: () => void;
  total: number;
  saving: boolean;
  views?: UseTableViewsResult;
}) {
  return (
    <div className="border-b border-neutral-100 px-4 py-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="Search vehicles"
          placeholder="Search plate, model, customer, CCE..."
          className="sm:max-w-xs sm:flex-1"
        />
        <Select
          aria-label="Filter by vehicle type"
          selectSize="sm"
          value={typeFilter}
          onChange={(e) => onType(e.target.value)}
          options={[
            { label: 'All types', value: '' },
            { label: 'PV', value: 'PV' },
            { label: 'CV', value: 'CV' },
            { label: 'BV', value: 'BV' },
          ]}
          className="sm:w-32"
        />
        <Select
          aria-label="Filter by servicing status"
          selectSize="sm"
          value={overdueFilter}
          onChange={(e) => onOverdue(e.target.value)}
          options={[
            { label: 'All servicing', value: '' },
            { label: 'Overdue / Due', value: 'servicing' },
          ]}
          className="sm:w-36"
        />
        <Input
          inputSize="sm"
          value={cceFilter}
          onChange={(e) => onCce(e.target.value)}
          aria-label="Filter by CCE"
          placeholder="Filter CCE..."
          className="sm:w-28"
        />
        {(search || typeFilter || cceFilter || overdueFilter) && (
          <Button variant="ghost" size="sm" onClick={onClear}>Clear filters</Button>
        )}
        {views && <TableViewManager views={views} label="CCE Fleet Listing" />}
        {canCreate && <Button variant="primary" size="sm" onClick={onCreate}>+ New Vehicle</Button>}
        <span className="text-xs text-neutral-500 sm:ml-auto">{total.toLocaleString()} vehicles{saving && ' • Saving...'}</span>
      </div>
    </div>
  );
}
