'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import ResponsiveTable, {
  type ResponsiveColumn,
  type SortState,
} from '@/components/ui/ResponsiveTable';
import FAB from '@/components/ui/fab';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import { usePageParam } from '@/hooks/useUrlState';
import CreateInspectionModal from './_components/CreateInspectionModal';
import EmptyState from '@/components/ui/EmptyState';
import ExportButton from '@/components/ui/ExportButton';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { PlateCell } from '@/components/ui/table';
import { formatDate } from '@/lib/utils';
import { typeLabel, typeTone } from './_lib/badges';

interface Inspection {
  [key: string]: unknown;
  id: number;
  vehicle_assetnum: string;
  vehicle_regno: string;
  inspection_type: string;
  status: string;
  inspector_name: string;
  inspection_date: string;
  mileage_reading: number | null;
  fuel_level: string | null;
  damage_count: number;
  photo_count: number;
  created_at: string;
}

interface PaginationData {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const typeOptions = [
  { label: 'All types', value: '' },
  { label: 'Pre-rental', value: 'pre_rental' },
  { label: 'Post-return', value: 'post_return' },
  { label: 'Ad hoc', value: 'ad_hoc' },
];

const statusOptions = [
  { label: 'All statuses', value: '' },
  { label: 'Draft', value: 'draft' },
  { label: 'In progress', value: 'in_progress' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Reviewed', value: 'reviewed' },
  { label: 'Approved', value: 'approved' },
];

interface InspectionsResponse {
  success: boolean;
  data: {
    inspections: Inspection[];
    pagination: PaginationData;
  };
  error?: string;
}

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- filter draft/applied pairs are independent (draft updates per keystroke, applied on submit); reducer would couple unrelated update timing
/** Rows the (unfiltered) export would hold — known only for an unfiltered, loaded list. */
function unfilteredTotal(data: InspectionsResponse | undefined, filtered: boolean): number | undefined {
  return data && !filtered ? data.data.pagination.total : undefined;
}

export default function InspectionsPage() {
  const router = useRouter();
  // TODO: refactor to useReducer (9 useState — filter draft/applied pairs are related)
  const [showCreate, setShowCreate] = useState(false);

  // Filters — draft values are what the user is typing; applied values drive the query.
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [appliedType, setAppliedType] = useState('');
  const [appliedStatus, setAppliedStatus] = useState('');
  const [page, setPage] = usePageParam();
  // Column sort applies to the fetched page only — the API returns its own order.
  const [sort, setSort] = useState<SortState | null>(null);

  const hasActiveFilters = Boolean(appliedSearch || appliedType || appliedStatus);

  const { data, isLoading, isError, error, refetch } = useQuery<InspectionsResponse, Error>({
    queryKey: ['inspections', { page, appliedSearch, appliedType, appliedStatus }],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('pageSize', '20');
      if (appliedSearch) params.set('vehicle', appliedSearch);
      if (appliedType) params.set('type', appliedType);
      if (appliedStatus) params.set('status', appliedStatus);

      const res = await fetch(`/api/inspections?${params}`);
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const json: InspectionsResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to load inspections');
      return json;
    },
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchInterval: 10_000,
  });

  const inspections = useMemo(() => data?.data.inspections ?? [], [data]);
  const pagination = data?.data.pagination ?? { page: 1, pageSize: 20, total: 0, totalPages: 0 };

  const rows = useMemo(() => {
    if (!sort) return inspections;
    const { key, direction } = sort;
    return inspections.toSorted((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av == null && bv == null) return 0;
      if (av == null) return direction === 'asc' ? 1 : -1;
      if (bv == null) return direction === 'asc' ? -1 : 1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return direction === 'asc' ? av - bv : bv - av;
      }
      return direction === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [inspections, sort]);

  const handleSearch = () => {
    setAppliedSearch(search);
    setAppliedType(typeFilter);
    setAppliedStatus(statusFilter);
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearch('');
    setTypeFilter('');
    setStatusFilter('');
    setAppliedSearch('');
    setAppliedType('');
    setAppliedStatus('');
    setPage(1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSearch();
  };

  const columns: ResponsiveColumn<Inspection>[] = [
    {
      key: 'id',
      header: 'ID',
      sortable: true,
      cell: (row) => <span className="font-bold text-primary-accessible text-sm">#{row.id}</span>,
    },
    {
      key: 'vehicle_assetnum',
      header: 'Vehicle',
      sortable: true,
      cell: (row) => <PlateCell plate={row.vehicle_assetnum} className="text-sm font-bold" />,
    },
    {
      key: 'vehicle_regno',
      header: 'Reg no',
      cell: (row) => <PlateCell plate={row.vehicle_regno} className="text-sm" />,
    },
    {
      key: 'inspection_type',
      header: 'Type',
      cell: (row) => (
        <StatusBadge tone={typeTone(row.inspection_type)} size="sm">
          {typeLabel(row.inspection_type)}
        </StatusBadge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <StatusBadge status={row.status} size="sm" />
      ),
    },
    {
      key: 'inspector_name',
      header: 'Inspector',
      cell: (row) => <span className="text-sm font-medium">{row.inspector_name || '-'}</span>,
    },
    {
      key: 'inspection_date',
      header: 'Date',
      sortable: true,
      cell: (row) => <span className="whitespace-nowrap text-sm font-medium tabular-nums">{formatDate(row.inspection_date)}</span>,
    },
    {
      key: 'mileage_reading',
      header: 'Mileage',
      cell: (row) => <span className="text-sm font-medium">{row.mileage_reading != null ? row.mileage_reading.toLocaleString() : '-'}</span>,
    },
    {
      key: 'damage_count',
      header: 'Damages',
      cell: (row) => (
        <span className={row.damage_count > 0 ? 'text-[var(--status-danger-fg)] font-bold text-sm' : 'text-sm font-medium'}>
          {row.damage_count}
        </span>
      ),
    },
    {
      key: 'photo_count',
      header: 'Photos',
      cell: (row) => <span className="text-sm font-medium">{row.photo_count}</span>,
    },
  ];

  return (
    <Page layout="flat">
      <PageHeader
        title="Inspections"
        actions={
          <>
            <ExportButton
              items={[{ type: 'inspections', label: 'Inspections' }]}
              rowCount={unfilteredTotal(data, hasActiveFilters)}
              loadedCount={inspections.length}
              totalCount={data?.data.pagination.total}
            />
            <Button onClick={() => setShowCreate(true)}>New inspection</Button>
          </>
        }
      />

      {/* Filters */}
      <div className="flat-toolbar space-y-2">
        <Input
          aria-label="Search vehicle"
          placeholder="Search vehicle assetnum or reg no…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
          <Select
            facet
            options={typeOptions}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Inspection type"
            className="shrink-0 w-44 text-sm font-medium"
          />
          <Select
            facet
            options={statusOptions}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Status"
            className="shrink-0 w-44 text-sm font-medium"
          />
          <Button variant="secondary" onClick={handleSearch} className="shrink-0 text-sm font-bold">
            Search
          </Button>
        </div>
      </div>

      {/* Table / Error / Empty surfaces */}
      {isError ? (
        <EmptyState
          tone="error"
          title="Failed to load inspections"
          description={error?.message}
          action={<Button onClick={() => refetch()}>Retry</Button>}
        />
      ) : !isLoading && inspections.length === 0 ? (
        <EmptyState
          title="No inspections"
          description={
            hasActiveFilters
              ? 'No inspections match the current filters. Try clearing them to see all inspections.'
              : 'No inspections yet. Create your first inspection to get started.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" onClick={handleClearFilters}>Clear filters</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ResponsiveTable<Inspection>
            columns={columns}
            data={rows}
            rowKey={(row) => String(row.id)}
            loading={isLoading}
            emptyTitle="No inspections found."
            sort={sort}
            onSortChange={setSort}
            onRowClick={(row) => router.push(`/inspections/${row.id}`)}
            mobileCard={(row) => (
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-primary-accessible text-sm">#{row.id}</p>
                    <p className="text-xs font-medium text-neutral-500 mt-0.5">{row.vehicle_regno || row.vehicle_assetnum}</p>
                  </div>
                  <StatusBadge status={row.status} size="sm" />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge tone={typeTone(row.inspection_type)} size="sm">
                    {typeLabel(row.inspection_type)}
                  </StatusBadge>
                  <span className="text-xs font-medium text-neutral-500">{formatDate(row.inspection_date)}</span>
                </div>
                {row.inspector_name && (
                  <p className="text-xs font-bold text-neutral-500 mt-1">Inspector: {row.inspector_name}</p>
                )}
              </div>
            )}
          />

          <Pagination
            page={pagination.page}
            pageCount={pagination.totalPages}
            onPage={setPage}
            total={pagination.total}
            pageSize={pagination.pageSize}
            noun="inspection"
          />
        </>
      )}

      {/* FAB for mobile */}
      <FAB label="New inspection" onClick={() => setShowCreate(true)} />

      {/* Create Modal */}
      {showCreate && (
        <CreateInspectionModal
          onClose={() => setShowCreate(false)}
          onCreated={(id) => {
            setShowCreate(false);
            router.push(`/inspections/${id}`);
          }}
        />
      )}
    </Page>
  );
}
