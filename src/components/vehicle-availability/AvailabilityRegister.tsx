'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import TablePager from '@/components/ui/TablePager';
import { usePagedRows } from '@/components/ui/table/usePagedRows';
import { fmtCount } from '@/lib/format/number';
import { useDebounced } from '@/hooks/useDebounced';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import CreateVehicleModal from '@/components/fleet/CreateVehicleModal';
import type { ModuleView } from '@/components/replacements/ViewToggle';
import AvailabilityFilters from './AvailabilityFilters';
import AvailabilityStatsStrip from './AvailabilityStatsStrip';
import GroupedAvailabilityTable from './GroupedAvailabilityTable';
import AvailabilityBoard from './AvailabilityBoard';
import LongTermTable from './LongTermTable';
import ReplacementsTabFrame from './ReplacementsTabFrame';
import { isEndingSoon, withComputedDaysOut } from './helpers';
import { AVAILABILITY_CREATE_FIELDS } from './registerFields';
import { matchesStatusKey, statusFilterOptions } from './statusVocabulary';
import type { AvailabilityRow, AvailabilitySave, AvailabilityStats, TabKey } from './types';

interface ApiResponse {
  success: boolean;
  data: AvailabilityRow[];
  stats: AvailabilityStats;
}

/** Grouped tables page across bands; ~200 keeps a normal register on one page. */
const REGISTER_PAGE_SIZE = 200;

function countedOptions(record: Record<string, number> = {}): { label: string; value: string; count: number }[] {
  return Object.entries(record)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, count]) => ({ label: k, value: k, count }));
}

async function fetchRegister(tab: TabKey, q: string, category: string): Promise<ApiResponse> {
  const params = new URLSearchParams({ tab });
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  const res = await fetch(`/api/vehicle-availability?${params}`);
  if (!res.ok) {
    const err: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
  const json: Partial<ApiResponse> & { error?: string } = await res.json().catch(() => ({}));
  if (!json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as ApiResponse;
}

async function patchRegisterRow(id: string, fields: Record<string, unknown>): Promise<void> {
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
}

/** Inline edits staged and flushed through the SaveBar; permission-aware. */
function useRegisterEdits() {
  const edits = useStagedEdits({
    queryKey: ['vehicle-availability'],
    patchRow: patchRegisterRow,
    applyOptimistic: (old, id, field, value) => {
      const o = old as ApiResponse | undefined;
      if (!o?.data) return old;
      return { ...o, data: o.data.map((r) => (String(r.id) === id ? { ...r, [field]: value } : r)) };
    },
  });
  useUnsavedGuard(edits.isDirty);
  const { stage } = edits;
  const onSave: AvailabilitySave = useCallback((id, field, value) => stage(String(id), field, value), [stage]);
  // null = permissions unknown/loading → every field editable (server still enforces).
  const editableFields = useEditableFields('vehicle-availability');
  const canEdit = useCallback((field: string) => editableFields === null || editableFields.has(field), [editableFields]);
  return { edits, onSave, canEdit };
}

interface AvailabilityRegisterProps {
  /** Which availability tab to render (close-rental / available / loust / long-term). */
  tab: TabKey;
  /** Table (default) or read-only Board presentation of the same rows. */
  view?: ModuleView;
  /** The universal search value from the combined page. */
  q?: string;
  /** The universal search control, shown in this tab's toolbar. */
  search?: ReactNode;
}

/**
 * One availability register tab on the shared Replacements tab frame: stats,
 * toolbar (search · status · category · new vehicle), grouped / long-term
 * table or board, pager, save bar. Mount with key={tab} so filters reset.
 * Status filters client-side by the shared status key, so "LT" and
 * "Long Term" (and casing variants) are one choice.
 */
export default function AvailabilityRegister({ tab, view = 'table', q = '', search }: AvailabilityRegisterProps) {
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const debouncedQ = useDebounced(q.trim(), 350);
  const clearFilters = () => { setStatus(''); setCategory(''); };

  const query = useQuery<ApiResponse>({
    queryKey: ['vehicle-availability', tab, debouncedQ, category],
    queryFn: () => fetchRegister(tab, debouncedQ, category),
  });
  const { edits, onSave, canEdit } = useRegisterEdits();

  const stats = query.data?.stats;
  // Days out is always derived from Date Out, never the stored sheet value.
  const rows = useMemo(
    () => (query.data?.data ?? []).filter((r) => matchesStatusKey(r.status, status)).map((r) => withComputedDaysOut(r)),
    [query.data, status],
  );
  const paged = usePagedRows(rows, `${tab}|${debouncedQ}|${status}|${category}`, REGISTER_PAGE_SIZE);
  const hasActiveFilters = Boolean(status || category);
  const endingSoon = useMemo(() => (tab === 'long-term' ? rows.filter((r) => isEndingSoon(r.contractEndDate)).length : 0), [tab, rows]);
  const longTerm = tab === 'long-term' && view !== 'board';

  return (
    <ReplacementsTabFrame
      overlays={
        <>
          <CreateVehicleModal title="Add vehicle" endpoint="/api/vehicle-availability" fields={AVAILABILITY_CREATE_FIELDS} open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => { void query.refetch(); }} />
          <SaveBar count={edits.count} saving={edits.saving} error={edits.error} onSave={edits.save} onDiscard={edits.discard} />
        </>
      }
      stats={
        <AvailabilityStatsStrip
          stats={stats}
          loading={query.isPending}
          tab={tab}
          status={status}
          category={category}
          onStatusChip={(key) => setStatus((prev) => (prev === key ? '' : key))}
          onCategoryChip={(v) => setCategory((prev) => (prev === v ? '' : v))}
          onClearFilters={clearFilters}
          endingSoon={endingSoon}
        />
      }
      search={search}
      filters={
        <AvailabilityFilters
          tab={tab}
          status={status}
          onStatusChange={setStatus}
          category={category}
          onCategoryChange={setCategory}
          statusOptions={statusFilterOptions(stats?.byStatus)}
          categoryOptions={countedOptions(stats?.byCategory)}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />
      }
      summary={query.isPending ? 'Loading vehicles…' : fmtCount(rows.length, 'vehicle')}
      actions={<Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>+ New vehicle</Button>}
      query={query}
      isEmpty={rows.length === 0}
      empty={
        hasActiveFilters || debouncedQ
          ? { title: 'No vehicles match your filters', description: 'Try a different search or clear the filters.', action: hasActiveFilters ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined }
          : { title: 'No vehicles in this tab yet', description: 'Run the availability import to populate this register.' }
      }
      pager={longTerm ? undefined : (
        <TablePager page={paged.page} pageCount={paged.pageCount} pageSize={paged.pageSize} total={paged.total} noun="vehicle" onPage={paged.setPage} />
      )}
    >
      <RegisterBody tab={tab} view={view} rows={longTerm ? rows : paged.rows} onSave={onSave} canEdit={canEdit} />
    </ReplacementsTabFrame>
  );
}

interface RegisterBodyProps {
  tab: TabKey;
  view: ModuleView;
  rows: AvailabilityRow[];
  onSave: AvailabilitySave;
  canEdit: (field: string) => boolean;
}

/** Board · long-term register · grouped register. */
function RegisterBody({ tab, view, rows, onSave, canEdit }: RegisterBodyProps) {
  if (view === 'board') return <AvailabilityBoard rows={rows} onSave={onSave} canEdit={canEdit} />;
  if (tab === 'long-term') return <LongTermTable rows={rows} onSave={onSave} canEdit={canEdit} />;
  return <GroupedAvailabilityTable rows={rows} variant={tab} onSave={onSave} canEdit={canEdit} />;
}
