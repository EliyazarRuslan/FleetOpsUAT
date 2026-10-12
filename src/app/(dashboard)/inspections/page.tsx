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
import Modal from '@/components/ui/modal';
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
  const [page, setPage] = useState(1);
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
        <span className={row.damage_count > 0 ? 'text-red-600 font-bold text-sm' : 'text-sm font-medium'}>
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
    <Page>
      <PageHeader
        title="Inspections"
        actions={
          <>
            <ExportButton items={[{ type: 'inspections', label: 'Inspections' }]} rowCount={unfilteredTotal(data, hasActiveFilters)} />
            <Button onClick={() => setShowCreate(true)}>New inspection</Button>
          </>
        }
      />

      {/* Filters */}
      <div className="space-y-2">
        <Input
          placeholder="Search vehicle assetnum or reg no…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
          <Select
            options={typeOptions}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="shrink-0 w-44 text-sm font-medium"
          />
          <Select
            options={statusOptions}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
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
                  <p className="text-xs font-bold text-neutral-400 mt-1">Inspector: {row.inspector_name}</p>
                )}
              </div>
            )}
          />

          {pagination.total > 0 && (
            <div className="flex items-center justify-between px-1">
              <p className="text-xs text-neutral-500">
                {(pagination.page - 1) * pagination.pageSize + 1}–
                {Math.min(pagination.page * pagination.pageSize, pagination.total)} of{' '}
                {pagination.total.toLocaleString()}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="compact"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                >
                  Prev
                </Button>
                <span className="text-xs text-neutral-500">
                  {pagination.page}/{Math.max(1, pagination.totalPages)}
                </span>
                <Button
                  variant="outline"
                  size="compact"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={pagination.page >= pagination.totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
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

function CreateInspectionModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: number) => void;
}) {
  const [form, setForm] = useState({
    vehicle_regno: '',
    inspection_type: 'pre_rental',
    booking_id: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vehicle_regno.trim()) {
      setError('Vehicle reg no is required');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const body: Record<string, string> = {
        vehicle_assetnum: form.vehicle_regno.trim(),
        vehicle_regno: form.vehicle_regno.trim(),
        inspection_type: form.inspection_type,
      };
      if (form.booking_id.trim()) body.booking_id = form.booking_id.trim();

      const res = await fetch('/api/inspections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError((j as { error?: string }).error || 'Failed to create inspection');
        return;
      }
      const json = await res.json();
      if (json.success) {
        onCreated(json.data.id);
      } else {
        setError(json.error || 'Failed to create inspection');
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={true} onClose={onClose} title="New inspection" size="md">
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-2xl text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        <Input
          label="Vehicle reg no"
          required
          value={form.vehicle_regno}
          onChange={(e) => setForm(prev => ({ ...prev, vehicle_regno: e.target.value.toUpperCase() }))}
          placeholder="e.g. SBA1234A"
          className="text-sm font-medium"
        />

        <Select
          label="Inspection type"
          required
          value={form.inspection_type}
          onChange={(e) => setForm(prev => ({ ...prev, inspection_type: e.target.value }))}
          options={[
            { label: 'Pre-rental', value: 'pre_rental' },
            { label: 'Post-return', value: 'post_return' },
            { label: 'Ad hoc', value: 'ad_hoc' },
          ]}
          className="text-sm font-medium"
        />

        <Input
          label="Booking ID"
          value={form.booking_id}
          onChange={(e) => setForm(prev => ({ ...prev, booking_id: e.target.value }))}
          placeholder="Optional"
          hint="Leave empty for standalone inspection"
          className="text-sm font-medium"
        />

        <div className="flex gap-3 justify-end pt-2">
          <Button variant="outline" onClick={onClose} type="button" className="text-sm font-bold">
            Cancel
          </Button>
          <Button type="submit" loading={submitting} className="text-sm font-bold">
            Create
          </Button>
        </div>
      </form>
    </Modal>
  );
}
