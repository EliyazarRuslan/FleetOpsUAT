'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import SaveBar from '@/components/ui/SaveBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import {
  CLAIM_TYPES,
  isAccidentTabKey,
  REGISTER_SECTIONS,
  REGISTER_TABS,
  type AccidentAction,
  type AccidentTabKey,
} from '@/lib/accidentCases';
import AccidentFilters from '@/components/accidents/AccidentFilters';
import AccidentStatsStrip from '@/components/accidents/AccidentStatsStrip';
import AccidentTabBar from '@/components/accidents/AccidentTabBar';
import GroupedAccidentTable from '@/components/accidents/GroupedAccidentTable';
import type { AccidentRow, AccidentSave, AccidentStats } from '@/components/accidents/types';

interface ApiResponse {
  success: boolean;
  data: AccidentRow[];
  stats: AccidentStats;
}

// "Log Accident" modal fields — POST /api/accidents contract (Backlog only).
const CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle No', required: true },
  { key: 'mxAccidentNo', label: 'MX Accident No' },
  { key: 'orderId', label: 'Pitstop Order Id' },
  {
    key: 'claimType',
    label: 'Claim Type',
    type: 'select',
    options: CLAIM_TYPES.map((c) => ({ value: c.value, label: c.label })),
  },
  {
    key: 'section',
    label: 'Group',
    type: 'select',
    options: REGISTER_SECTIONS.BACKLOG.map((s) => ({ value: s.key, label: s.label })),
  },
  { key: 'cce', label: 'CCE' },
  { key: 'dateOfAccident', label: 'Date of Accident', placeholder: '13/07/2026 0930HRS' },
  { key: 'description', label: 'Accident Description' },
  { key: 'workshop', label: 'Workshop' },
  { key: 'customer', label: 'Customer' },
  { key: 'vehicleModel', label: 'Vehicle Model' },
  { key: 'dateInWs', label: 'Date in Workshop', type: 'date' },
  { key: 'estReadyDate', label: 'Est Ready Date', type: 'date' },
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

function AccidentsInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const rawTab = searchParams.get('tab') ?? 'backlog';
  const tab: AccidentTabKey = isAccidentTabKey(rawTab) ? rawTab : 'backlog';
  const register = REGISTER_TABS.find((t) => t.key === tab)?.db ?? 'BACKLOG';

  const [q, setQ] = useState('');
  const [section, setSection] = useState('');
  const [cce, setCce] = useState('');
  const [claimType, setClaimType] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const debouncedQ = useDebounced(q, 350);

  const handleTabChange = (next: AccidentTabKey) => {
    if (next === tab) return;
    setQ('');
    setSection('');
    setCce('');
    setClaimType('');
    router.replace(`/accidents?tab=${next}`);
  };

  const clearFilters = () => {
    setQ('');
    setSection('');
    setCce('');
    setClaimType('');
  };

  const { data, isLoading, isError, refetch } = useQuery<ApiResponse>({
    queryKey: ['accidents', tab, debouncedQ.trim(), section, cce, claimType],
    queryFn: async () => {
      const params = new URLSearchParams({ tab });
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (section) params.set('section', section);
      if (cce) params.set('cce', cce);
      if (claimType) params.set('claimType', claimType);
      const res = await fetch(`/api/accidents?${params}`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      let json: Partial<ApiResponse> & { error?: string } = {};
      try {
        json = await res.json();
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as ApiResponse;
    },
  });

  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('accidents');
  const { canCreate, canDo } = useModulePermissions('accidents');
  const canEdit = useCallback(
    (field: string) => editableFields === null || editableFields.has(field),
    [editableFields],
  );

  // Inline edits are staged and flushed via SaveBar.
  const { stage, isDirty, count, saving, save, discard } = useStagedEdits({
    queryKey: ['accidents'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/accidents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) {
        const errJson: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(errJson.error ?? `HTTP ${res.status}`);
      }
      const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
    },
    applyOptimistic: (old, id, field, value) => {
      const o = old as ApiResponse | undefined;
      if (!o?.data) return old;
      return { ...o, data: o.data.map((r) => (r.id === id ? { ...r, [field]: value } : r)) };
    },
  });
  useUnsavedGuard(isDirty);
  const handleSave: AccidentSave = useCallback(
    (id, field, value) => stage(id, field, value),
    [stage],
  );

  // Lifecycle actions apply immediately (they move the case between groups /
  // registers server-side) and then refresh both tabs.
  const handleAction = useCallback(
    async (id: string, action: AccidentAction) => {
      const res = await fetch('/api/accidents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) {
        const errJson: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(errJson.error ?? `HTTP ${res.status}`);
      }
      const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ['accidents'] });
    },
    [queryClient],
  );

  const rows = useMemo(() => data?.data ?? [], [data]);
  const stats = data?.stats;
  const statsLoading = isLoading && !data;
  const hasActiveFilters = Boolean(q.trim() || section || cce || claimType);

  const tabLabel = REGISTER_TABS.find((t) => t.key === tab)?.label ?? tab;
  const cceOptions = useMemo(() => countedOptions(stats?.byCce), [stats]);
  const claimTypeOptions = useMemo(() => countedOptions(stats?.byClaimType), [stats]);

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader
        eyebrow="Operations"
        title="Accident"
        description={statsLoading ? '—' : `${(stats?.total ?? 0).toLocaleString()} cases · ${tabLabel}`}
        actions={
          canCreate ? (
            <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
              + Log Accident
            </Button>
          ) : null
        }
      />

      <CreateVehicleModal
        title="Log Accident"
        endpoint="/api/accidents"
        fields={CREATE_FIELDS}
        size="lg"
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { void refetch(); }}
      />

      <AccidentStatsStrip
        stats={stats}
        loading={statsLoading}
        register={register}
        section={section}
        onSectionChip={(v) => setSection((prev) => (prev === v ? '' : v))}
        onClearFilters={clearFilters}
      />

      <AccidentTabBar activeTab={tab} onTabChange={handleTabChange} activeCount={statsLoading ? null : stats?.total} />

      <AccidentFilters
        register={register}
        q={q}
        onQChange={setQ}
        section={section}
        onSectionChange={setSection}
        cce={cce}
        onCceChange={setCce}
        claimType={claimType}
        onClaimTypeChange={setClaimType}
        cceOptions={cceOptions}
        claimTypeOptions={claimTypeOptions}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      />

      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load accident cases"
          description="Something went wrong while fetching the accident register."
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : statsLoading ? (
        <LoadingSkeleton />
      ) : rows.length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            title="No accident cases match your filters"
            description="Try a different search or clear the active filters."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No accident cases in this register yet"
            description="Log an accident or run the accident-cases import to populate it."
          />
        )
      ) : (
        <GroupedAccidentTable rows={rows} register={register} onSave={handleSave} onAction={handleAction} canEdit={canEdit} canDo={canDo} />
      )}

      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
    </div>
  );
}

export default function AccidentsPage() {
  return (
    <Suspense fallback={null}>
      <AccidentsInner />
    </Suspense>
  );
}
