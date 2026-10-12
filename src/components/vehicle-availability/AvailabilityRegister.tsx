'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SaveBar from '@/components/ui/SaveBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import AvailabilityFilters from './AvailabilityFilters';
import AvailabilityStatsStrip from './AvailabilityStatsStrip';
import GroupedAvailabilityTable from './GroupedAvailabilityTable';
import AvailabilityBoard from './AvailabilityBoard';
import LongTermTable from './LongTermTable';
import type { ModuleView } from '@/components/replacements/ViewToggle';
import { isEndingSoon, withComputedDaysOut } from './helpers';
import type { AvailabilityRow, AvailabilitySave, AvailabilityStats, TabKey } from './types';

interface ApiResponse {
  success: boolean;
  data: AvailabilityRow[];
  stats: AvailabilityStats;
}

// "New Vehicle" modal fields — POST /api/vehicle-availability contract.
const CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle No', required: true },
  {
    key: 'sourceTab',
    label: 'Register Tab',
    type: 'select',
    options: [
      { value: 'AVAILABLE', label: 'Available / ST / TD / Workshop' },
      { value: 'CLOSE_RENTAL', label: 'Close Rental' },
      { value: 'LOUST', label: 'LOUST' },
      { value: 'LONG_TERM', label: 'Long Term' },
    ],
  },
  { key: 'makeModel', label: 'Make & Model' },
  { key: 'colour', label: 'Colour' },
  { key: 'status', label: 'Status' },
  { key: 'ownership', label: 'Ownership' },
  { key: 'location', label: 'Location' },
  { key: 'customer', label: 'Customer' },
  { key: 'company', label: 'Company' },
  { key: 'sales', label: 'Sales' },
  { key: 'mileage', label: 'Mileage' },
  { key: 'remarks', label: 'Remarks' },
];

function useDebounced(value: string, delay = 350): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(h);
  }, [value, delay]);
  return debounced;
}

function countedOptions(record: Record<string, number> = {}): { label: string; value: string }[] {
  return Object.entries(record)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, count]) => ({ label: `${k} (${count})`, value: k }));
}

function LoadingSkeleton() {
  return (
    <output aria-busy className="card block overflow-hidden">
      <div className="hidden space-y-3 p-4 md:block">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 w-40 rounded" />
            <Skeleton className="h-4 w-20 rounded" />
            <Skeleton className="h-4 flex-1 rounded" />
          </div>
        ))}
      </div>
      <div className="space-y-3 p-4 md:hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-3 w-44 rounded" />
          </div>
        ))}
      </div>
    </output>
  );
}

interface AvailabilityRegisterProps {
  /** Which availability tab to render (close-rental / available / loust / long-term). */
  tab: TabKey;
  /** Table (default) or read-only kanban Board presentation of the same rows. */
  view?: ModuleView;
  /** Controlled search from the combined page's universal bar. When set, the
   *  register hides its own search box and filters by this value. */
  q?: string;
}

/**
 * One availability register tab — stats strip, filters, grouped/flat table,
 * create modal and staged-edit save bar. Extracted from the standalone
 * Vehicle Availability page so the combined "Vehicle Availability &
 * Replacement" page can host it next to the Replacement Pool tab.
 * Mount with key={tab} so filters reset naturally on tab switches.
 */
export default function AvailabilityRegister({ tab, view = 'table', q: externalQ }: AvailabilityRegisterProps) {
  const [localQ, setLocalQ] = useState('');
  const controlledSearch = externalQ !== undefined;
  const q = controlledSearch ? externalQ : localQ;
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const debouncedQ = useDebounced(q, 350);

  const clearFilters = () => {
    setLocalQ('');
    setStatus('');
    setCategory('');
  };

  const { data, isLoading, isError, refetch } = useQuery<ApiResponse>({
    queryKey: ['vehicle-availability', tab, debouncedQ.trim(), status, category],
    queryFn: async () => {
      const params = new URLSearchParams({ tab });
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      const res = await fetch(`/api/vehicle-availability?${params}`);
      if (!res.ok) {
        const err: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      let json: Partial<ApiResponse> & { error?: string } = {};
      try {
        json = await res.json();
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as ApiResponse;
    },
  });

  const stats = data?.stats;
  const statsLoading = isLoading && !data;

  // Inline edits (status / category / remarks) are staged and flushed via SaveBar.
  const { stage, isDirty, count, saving, error, save, discard } = useStagedEdits({
    queryKey: ['vehicle-availability'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/vehicle-availability', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: Number(id), ...fields }),
      });
      if (!res.ok) {
        const err: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
    },
    applyOptimistic: (old, id, field, value) => {
      const o = old as ApiResponse | undefined;
      if (!o?.data) return old;
      return { ...o, data: o.data.map((r) => (String(r.id) === id ? { ...r, [field]: value } : r)) };
    },
  });
  useUnsavedGuard(isDirty);
  const handleSave: AvailabilitySave = useCallback(
    (id, field, value) => stage(String(id), field, value),
    [stage],
  );

  // Permission-aware inline editing: greys + disables editors the role can't edit.
  // null = permissions unknown/loading → treat every field as editable (server still enforces).
  const editableFields = useEditableFields('vehicle-availability');
  const canEdit = useCallback(
    (field: string) => editableFields === null || editableFields.has(field),
    [editableFields],
  );

  // Days out is always derived from Date Out, never the stored sheet value.
  const rows = useMemo(() => (data?.data ?? []).map((r) => withComputedDaysOut(r)), [data]);
  const hasActiveFilters = Boolean(q.trim() || status || category);

  const statusOptions = useMemo(() => countedOptions(stats?.byStatus), [stats]);
  const categoryOptions = useMemo(() => countedOptions(stats?.byCategory), [stats]);
  const endingSoon = useMemo(
    () => (tab === 'long-term' ? rows.filter((r) => isEndingSoon(r.contractEndDate)).length : 0),
    [tab, rows],
  );

  return (
    <div className="space-y-4">
      <CreateVehicleModal
        title="New Vehicle"
        endpoint="/api/vehicle-availability"
        fields={CREATE_FIELDS}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { void refetch(); }}
      />

      <AvailabilityStatsStrip
        stats={stats}
        loading={statsLoading}
        tab={tab}
        status={status}
        category={category}
        onStatusChip={(v) => setStatus((prev) => (prev === v ? '' : v))}
        onCategoryChip={(v) => setCategory((prev) => (prev === v ? '' : v))}
        onClearFilters={clearFilters}
        endingSoon={endingSoon}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <AvailabilityFilters
            tab={tab}
            q={q}
            onQChange={setLocalQ}
            showSearch={!controlledSearch}
            status={status}
            onStatusChange={setStatus}
            category={category}
            onCategoryChange={setCategory}
            statusOptions={statusOptions}
            categoryOptions={categoryOptions}
            hasActiveFilters={hasActiveFilters}
            onClear={clearFilters}
          />
        </div>
        <Button variant="primary" size="md" onClick={() => setCreateOpen(true)} className="shrink-0">
          + New Vehicle
        </Button>
      </div>

      <RegisterContent
        tab={tab}
        view={view}
        rows={rows}
        isError={isError}
        statsLoading={statsLoading}
        hasActiveFilters={hasActiveFilters}
        onRetry={() => refetch()}
        onClearFilters={clearFilters}
        onSave={handleSave}
        canEdit={canEdit}
      />

      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
    </div>
  );
}

interface RegisterContentProps {
  tab: TabKey;
  view: ModuleView;
  rows: AvailabilityRow[];
  isError: boolean;
  statsLoading: boolean;
  hasActiveFilters: boolean;
  onRetry: () => void;
  onClearFilters: () => void;
  onSave: AvailabilitySave;
  canEdit: (field: string) => boolean;
}

/** Error → skeleton → empty → board / long-term / grouped table, in that priority. */
function RegisterContent({ tab, view, rows, isError, statsLoading, hasActiveFilters, onRetry, onClearFilters, onSave, canEdit }: RegisterContentProps) {
  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load vehicle availability"
        description="Something went wrong while fetching the availability register."
        action={
          <Button variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    );
  }
  if (statsLoading) return <LoadingSkeleton />;
  if (rows.length === 0) {
    if (hasActiveFilters) {
      return (
        <EmptyState
          title="No vehicles match your filters"
          description="Try a different search or clear the active filters."
          action={
            <Button variant="secondary" onClick={onClearFilters}>
              Clear filters
            </Button>
          }
        />
      );
    }
    return (
      <EmptyState
        title="No vehicles in this tab yet"
        description="Run the availability import to populate this register."
      />
    );
  }
  if (view === 'board') return <AvailabilityBoard rows={rows} />;
  if (tab === 'long-term') return <LongTermTable rows={rows} onSave={onSave} canEdit={canEdit} />;
  return <GroupedAvailabilityTable rows={rows} variant={tab as Exclude<TabKey, 'long-term'>} onSave={onSave} canEdit={canEdit} />;
}
