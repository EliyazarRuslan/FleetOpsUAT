'use client';

import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import Pagination from '@/components/ui/Pagination';
import QueryState from '@/components/ui/QueryState';
import { PLATE_COL } from '@/components/ui/table';
import { fmtCount } from '@/lib/format/number';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import CceText from '@/components/fleet/CceText';
import { displaySalesperson } from '@/lib/salesperson';
import FleetDataTable, { type DataColumn } from '../table/FleetDataTable';
import DataTableToolbar from '../table/DataTableToolbar';
import { hideableColumns, shownColumns } from '../table/dataTableModel';
import { useHiddenColumns } from '../table/useHiddenColumns';
import { useTableUrl } from '../table/useTableUrl';
import TableViewManager from '@/components/table-views/TableViewManager';
import { useFleetListingViews } from './useFleetListingViews';
import FleetDetailDrawer from './FleetDetailDrawer';
import FleetListingFilters, { type FleetFacets, type FleetFilterValues } from './FleetListingFilters';
import { CceCell, CustomerCell, DispatchFor, FleetMobileCards, ServicingCell, VehicleCell } from './FleetListingRows';
import { FLEET_COLUMNS, fleetColumnsFor, type FleetColumn } from './fleetListingColumns';
import { assignedOnly, fleetListQuery, fleetScope, type FleetListingVariant, type FleetScope } from './fleetListingQuery';
import { s } from './fleetListing.helpers';
import type { FleetResponse, FleetSaveFn, FleetVehicle } from './fleetListingTypes';

const PAGE_SIZE = 50;
const SORT_KEYS = FLEET_COLUMNS.flatMap((c) => (c.sortKey ? [c.sortKey] : []));

// "New vehicle" modal fields — POST /api/fleet contract.
const FLEET_CREATE_FIELDS: CreateFieldDef[] = [
  // A new vehicle is by definition not in the fleet list yet, so the plate stays free text.
  { key: 'vehicleNo', label: 'Vehicle plate', required: true, placeholder: 'e.g. SBA1234A' },
  { key: 'customerName', label: 'Customer', type: 'lookup', lookup: 'customer', placeholder: 'Search customer' },
  { key: 'model', label: 'Model' },
  // One field for the sheet's "Vehicle Type" and "Type of Vehicle": the API
  // stores both columns, so the value goes to both (nothing is lost).
  { key: 'vehicleType', label: 'Vehicle type', type: 'lookup', lookup: 'vehicleType', placeholder: 'Search vehicle type' },
  { key: 'workshop', label: 'Workshop', type: 'lookup', lookup: 'workshop', placeholder: 'Search workshop' },
  { key: 'salesman', label: 'Salesperson', type: 'lookup', lookup: 'salesperson', placeholder: 'Search salesperson' },
  { key: 'cceCustomer', label: 'Customer CCE', type: 'lookup', lookup: 'cce', placeholder: 'Search CCE' },
  { key: 'backupCce', label: 'Backup CCE', type: 'lookup', lookup: 'cce', placeholder: 'Search CCE' },
  { key: 'regDate', label: 'Registration date', type: 'date' },
  { key: 'contractStartDate', label: 'Contract start', type: 'date' },
  { key: 'contractEndDate', label: 'Contract end', type: 'date' },
  { key: 'userRemarks', label: 'User remarks' },
];

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
  return res.json() as Promise<T>;
}

function useFleetFacets(scope: FleetScope) {
  const qs = new URLSearchParams(Object.entries(scope)).toString();
  return useQuery({
    queryKey: ['fleet-facets', qs],
    staleTime: 60_000,
    queryFn: async () => (await getJson<{ data: FleetFacets }>(`/api/fleet/facets${qs ? `?${qs}` : ''}`)).data,
  });
}

function useFleetStaged() {
  const staged = useStagedEdits({
    queryKey: ['fleet-listing'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/fleet', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const data = old as FleetResponse | undefined;
      if (!data) return old;
      return { ...data, data: data.data.map((v) => (v.id === id ? { ...v, [field]: value } : v)) };
    },
  });
  useUnsavedGuard(staged.isDirty);
  return staged;
}

/** The listing's URL state: search/sort/page plus type, servicing, CCE and "Assigned only". */
function useListingState(variant: FleetListingVariant) {
  const url = useTableUrl(SORT_KEYS);
  const assigned = variant === 'cce' ? assignedOnly(url.params.get('tab'), url.params.get('assigned')) : null;
  const filters: FleetFilterValues = { type: url.params.get('type') ?? '', svc: url.params.get('svc') ?? '', cce: url.params.get('cce') ?? '', assigned };
  const scope = fleetScope(variant, Boolean(assigned));
  const exportParams = { ...scope, q: url.search.query, type: filters.type, svc: filters.svc, cceIs: filters.cce, sort: url.sort.key, dir: url.sort.key ? url.sort.dir : '' };
  const query = fleetListQuery({ scope, q: url.search.query, type: filters.type, svc: filters.svc, cceIs: filters.cce, sort: url.sort, page: url.page, limit: PAGE_SIZE });
  // "Assigned only" is written as 1/0: its default depends on the tab link (on for the old Active fleet listing).
  const setFilter = (key: 'type' | 'svc' | 'cce' | 'assigned', value: string | boolean) =>
    url.setFilter(key, typeof value === 'boolean' ? (value ? '1' : '0') : value);
  const clearFilters = () => url.setFilters({ type: null, svc: null, cce: null, assigned: assigned ? '0' : null });
  return { url, filters, scope, query, exportParams, setFilter, clearFilters };
}

/** Column picker + layout: saved views on the CCE listing, the session-only picker elsewhere. */
function useListingColumns(url: ReturnType<typeof useTableUrl>, visible: FleetColumn[], viewsOn: boolean) {
  const hidden = useHiddenColumns();
  const saved = useFleetListingViews(url, visible, viewsOn);
  if (!viewsOn) {
    return {
      shown: <T,>(cols: DataColumn<T>[]) => shownColumns(cols, hidden.hidden),
      toolbar: { columns: hideableColumns(visible), hidden: hidden.hidden, onToggle: hidden.toggle, onReset: hidden.reset },
      layout: undefined,
      manager: undefined,
    };
  }
  return {
    shown: saved.order,
    toolbar: saved.toolbarColumns,
    layout: saved.layout,
    manager: <TableViewManager views={saved.views} label="CCE fleet listing" />,
  };
}

const CELLS: Record<FleetColumn['key'], (v: FleetVehicle, ctx: { open: (id: string) => void; mode: 'fleet' | 'idle' }) => ReactNode> = {
  vehicle: (v, ctx) => <VehicleCell v={v} onOpen={() => ctx.open(v.id)} />,
  customer: (v) => <CustomerCell v={v} />,
  model: (v) => s(v.model),
  cce: (v) => <CceCell v={v} />,
  backup: (v) => <CceText value={v.backupCce} emptyLabel="—" />,
  salesperson: (v) => <span className="whitespace-nowrap">{displaySalesperson(s(v.salesman))}</span>,
  servicing: (v) => <ServicingCell v={v} />,
  dispatch: (v, ctx) => <DispatchFor v={v} mode={ctx.mode} />,
};

function toDataColumns(cols: FleetColumn[], ctx: { open: (id: string) => void; mode: 'fleet' | 'idle' }): DataColumn<FleetVehicle>[] {
  return cols.map((c) => ({
    key: c.key,
    label: c.label,
    sortKey: c.sortKey,
    className: c.key === 'vehicle' ? PLATE_COL : c.className,
    cell: (v: FleetVehicle) => CELLS[c.key](v, ctx),
  }));
}

interface FleetListingTabProps {
  /** 'cce' = CCE fleet listing (with "Assigned only"); 'idle' = IDLE vehicles (Open Rental). */
  variant?: FleetListingVariant;
}

/** CCE fleet listing / IDLE vehicles on the shared fleet DataTable (server-side filter, sort and paging). */
export default function FleetListingTab({ variant = 'cce' }: FleetListingTabProps) {
  const { url, filters, scope, query: qs, exportParams, setFilter, clearFilters } = useListingState(variant);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const editableFields = useEditableFields('fleet-listing');
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const { canCreate } = useModulePermissions('fleet-listing');
  const { name } = usePeopleDirectory();
  const list = useQuery<FleetResponse>({ queryKey: ['fleet-listing', qs], queryFn: () => getJson<FleetResponse>(`/api/fleet?${qs}`), placeholderData: keepPreviousData });
  const facets = useFleetFacets(scope);
  const staged = useFleetStaged();
  const vehicles = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const mode = variant === 'idle' ? 'idle' : 'fleet';
  const visible = fleetColumnsFor(variant, vehicles);
  const cols = useListingColumns(url, visible, variant === 'cce');
  const columns = cols.shown(toDataColumns(visible, { open: setDetailId, mode }));

  return (
    <>
      <SaveBar count={staged.count} saving={staged.saving} error={staged.error} onSave={staged.save} onDiscard={staged.discard} />
      <DataTableToolbar
        search={{ value: url.search.input, onChange: url.search.onChange, onClear: url.search.clear, placeholder: 'Search plate, model, customer, CCE…', label: 'Search vehicles' }}
        filters={<FleetListingFilters values={filters} facets={facets.data} personName={name} onChange={setFilter} onClear={clearFilters} />}
        count={list.data ? fmtCount(total, 'vehicle') : undefined}
        saving={staged.saving}
        exportItem={{ type: 'fleet-listing', label: variant === 'idle' ? 'Idle vehicles' : 'Fleet listing', path: '/api/fleet/export/cce-fleet-listing', params: exportParams }}
        loadedCount={vehicles.length}
        exportRows={list.data ? total : undefined}
        columns={cols.toolbar}
        views={cols.manager}
        actions={canCreate && variant === 'cce' && <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>+ New vehicle</Button>}
      />
      <QueryState query={list} what="vehicles" bare isEmpty={vehicles.length === 0} empty={{ title: 'No vehicles match', description: 'Adjust the search or filters.' }}>
        <FleetDataTable columns={columns} rows={vehicles} rowKey={(v) => v.id} ariaLabel="Vehicles" sort={url.sort} onSort={url.onSort} onRowClick={(v) => setDetailId(v.id)} activeKey={detailId} layout={cols.layout} />
        <FleetMobileCards vehicles={vehicles} expandedId={expandedId} onExpand={setExpandedId} handleSave={staged.stage as FleetSaveFn} canEdit={canEdit} dispatchMode={mode} />
        <Pagination page={url.page} pageCount={list.data?.meta.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} noun="vehicle" onPage={url.setPage} />
      </QueryState>
      <FleetDetailDrawer vehicles={vehicles} openId={detailId} onClose={() => setDetailId(null)} handleSave={staged.stage} canEdit={canEdit} />
      <CreateVehicleModal title="Add vehicle" endpoint="/api/fleet" fields={FLEET_CREATE_FIELDS} open={showCreate} onClose={() => setShowCreate(false)} onCreated={() => { void list.refetch(); void facets.refetch(); }} size="lg" />
    </>
  );
}
