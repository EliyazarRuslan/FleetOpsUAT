'use client';

import { useState, useCallback, useMemo, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import { toast } from '@/components/ui/Toast';
import SaveBar from '@/components/ui/SaveBar';
import { useDebounced } from '@/hooks/useDebounced';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import CustodySearchModal from '@/components/replacements/CustodySearchModal';
import PoolBoard from '@/components/replacements/PoolBoard';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import { useCoverLoads } from '@/hooks/useCoverLoads';
import ViewToggle, { type ModuleView } from '@/components/replacements/ViewToggle';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import AssignReplacementModal from '@/app/(dashboard)/command-center/_components/AssignReplacementModal';
import AvailabilityRegister from '@/components/vehicle-availability/AvailabilityRegister';
import StandbyVehicleTab from '@/components/vehicle-availability/StandbyVehicleTab';
import UniversalVehicleSearch from '@/components/vehicle-availability/UniversalVehicleSearch';
import type { LocateTab } from '@/lib/vehicleLocate';
import { resolvePoolStatus, type ReplacementUrlState } from './_lib/replacementsUrl';
import { hasReadyToReturnDate } from './_lib/readyToReturn';
import { useUniversalSearch } from './_lib/useUniversalSearch';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { usePoolCategoryOrder } from '@/hooks/usePoolCategoryOrder';
import { AVAILABILITY_TABS } from '@/lib/availabilityStatus';
import { isTabKey } from '@/components/vehicle-availability/types';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import PoolAssignBanner from './_components/PoolAssignBanner';
import PoolDeleteCategoryDialog, { type PendingCategoryDelete } from './_components/PoolDeleteCategoryDialog';
import PoolListGate from './_components/PoolListGate';
import { compareVehicles, type SortKey, type SortState } from './_components/poolSort';
import PoolStatsCards from './_components/PoolStatsCards';
import PoolTableCard from './_components/PoolTableCard';
import PoolToolbar from './_components/PoolToolbar';
import { STATUS_OPTIONS, UNALLOCATED, type PoolGroup, type ReplacementVehicle, type Stats } from './_components/poolTypes';

// "New Vehicle" modal fields — POST /api/fleet/replacements contract.
const CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicle', label: 'Vehicle No', required: true },
  { key: 'makeModel', label: 'Make & Model' },
  { key: 'colour', label: 'Colour' },
  { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.map((opt) => ({ value: opt, label: opt })) },
  { key: 'ownership', label: 'Ownership' },
  { key: 'location', label: 'Location' },
  { key: 'carParkLocation', label: 'Car Park Location' },
  { key: 'mileage', label: 'Mileage', type: 'number' },
  { key: 'customer', label: 'Customer' },
  { key: 'le', label: 'LE' },
  { key: 'remarks', label: 'Remarks' },
];

// react-doctor-disable-next-line react-doctor/no-giant-component -- replacement pool page; helper subcomponents (cards, EmptyState) already extracted, parent owns shared pool data + URL state
function ReplacementPoolPageInner({ view, search, statusFilter, readyOnly, onFilterChange }: {
  view: ModuleView; search: string; statusFilter: string; readyOnly: boolean;
  onFilterChange: (patch: Partial<ReplacementUrlState>) => void;
}) {
  // Web API method bindings (URLSearchParams.get / router.replace) require `this`;
  // destructuring would throw "Illegal invocation" at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const assignVehicle = searchParams.get('assign');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [custodyOpen, setCustodyOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Swap flow: assign a new cover for the contract vehicle this row covers.
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Field-level edit grants for this module. null = loading/unknown → treat as
  // editable (the server enforces regardless); a Set greys fields the role lacks.
  const editableFields = useEditableFields('vehicle-availability');
  const canEdit = useCallback(
    (field: string) => editableFields === null || editableFields.has(field),
    [editableFields],
  );
  const { canCreate, canDo } = useModulePermissions('vehicle-availability');
  const canAssign = canDo('assign-replacement');

  // Server-side search — debounced so typing doesn't refetch per keystroke.
  const debouncedSearch = useDebounced(search, 350);

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: ReplacementVehicle[]; stats: Stats }>({
    queryKey: ['replacements', statusFilter, debouncedSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedSearch) params.set('q', debouncedSearch);
      const res = await fetch(`/api/fleet/replacements?${params}`);
      if (!res.ok) throw new Error(`Failed to load replacements (HTTP ${res.status})`);
      return res.json();
    },
  });

  // Inline row edits — staged buffer; persists only on Save (one PATCH per row,
  // all changed fields together). `stage` is aliased to `handleSave` so every
  // existing `onSave={handleSave}` call site stays unchanged.
  const { stage: handleSave, save, discard, isDirty, count, saving, error } = useStagedEdits({
    queryKey: ['replacements'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const d = old as { data: ReplacementVehicle[] } | undefined;
      if (!d) return old;
      return { ...d, data: d.data.map((v) => (v.id === id ? { ...v, [field]: value } : v)) };
    },
  });

  useUnsavedGuard(isDirty);

  // Assign flow is a distinct, immediate write (not part of the staged buffer):
  // it derives `replacementFor` then redirects, so it keeps its own mutation.
  const assignMutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replacements'] }),
  });

  const handleAssign = useCallback((poolVehicleId: string) => {
    if (!assignVehicle) return;
    assignMutation.mutate({ id: poolVehicleId, key: 'replacementFor', value: assignVehicle }, {
      onSuccess: () => {
        router.replace('/replacements');
      },
    });
  }, [assignVehicle, assignMutation, router]);
  // Pool vehicle id whose assign PATCH is in flight — rows show a spinner.
  const assigningId = assignMutation.isPending ? assignMutation.variables?.id ?? null : null;

  // Default: Make & Model A→Z within each allocation group. Header clicks
  // cycle asc → desc → off (off = API order) on any column.
  const [sort, setSort] = useState<SortState | null>({ key: 'makeModel', dir: 1 });
  // Client-side pagination — keeps the DOM to one page (~50 rows) of heavy
  // 14-cell rows instead of mounting the entire pool at once. Page is reset to
  // 1 from the same handlers that change the result set (search/status/sort), so
  // a narrowed list never strands the user on an out-of-range page — done in the
  // handlers rather than an effect to avoid cascading-render setState-in-effect.
  // 200/page: the pool is ~70 vehicles, so the allocation-grouped table stays a
  // single page (the bar hides itself) while a pathological pool still paginates.
  const PAGE_SIZE = 200;
  // Page is keyed to the search it was chosen for: a new universal-search
  // value (a prop, so no handler runs here) derives back to page 1 without an
  // effect or an adjust-state-on-prop-change.
  const [pageState, setPageState] = useState<{ q: string; page: number }>({ q: search, page: 1 });
  const page = pageState.q === search ? pageState.page : 1;
  const setPage = useCallback((next: number) => setPageState({ q: search, page: next }), [search]);
  const handleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev?.key === key
        ? prev.dir === 1 ? { key, dir: -1 } : null // asc → desc → off
        : { key, dir: 1 },
    );
    setPage(1);
  }, [setPage]);
  const handleStatusFilterChange = useCallback((value: string) => {
    onFilterChange({ status: value });
    setPage(1);
  }, [setPage, onFilterChange]);

  const rawVehicles = data?.data;
  const vehicles = useMemo(() => {
    const list = readyOnly ? (rawVehicles ?? []).filter(v => hasReadyToReturnDate(v.dateReadyToReturn)) : rawVehicles ?? [];
    if (!sort) return list;
    return list.slice().sort((a, b) => compareVehicles(a, b, sort));
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); compareVehicles is module-scope, memo recomputes on rawVehicles/sort change
  }, [rawVehicles, sort, readyOnly]);
  const stats = data?.stats ?? { total: 0, available: 0, replacementOut: 0, workshop: 0, reserved: 0, shortTerm: 0 };
  const statsLoading = isLoading && !data;

  const totalPages = Math.max(1, Math.ceil(vehicles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageVehicles = useMemo(
    () => vehicles.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [vehicles, safePage],
  );

  // Cover history for the contract vehicles this page covers — one batched
  // read, so every "Replacement For" cell can flag a repeat swap.
  const chainRoots = useMemo(() => pageVehicles.map((v) => v.replacementFor), [pageVehicles]);
  const chains = useChainSummaries(chainRoots);
  const chainFor = useCallback(
    (root: string | null) => (root ? chains.get(root.trim().toUpperCase()) : undefined),
    [chains],
  );
  // Inverse lookup for the same page: every root each pool vehicle is out
  // for, so a cover holding several contract vehicles can badge "Covers 3"
  // and release them one at a time.
  const coverPlates = useMemo(() => pageVehicles.map((v) => v.vehicle), [pageVehicles]);
  const loads = useCoverLoads(coverPlates);
  const loadFor = useCallback(
    (plate: string | null) => (plate ? loads.get(plate.trim().toUpperCase()) : undefined),
    [loads],
  );
  const releaseRootMutation = useMutation({
    mutationFn: async (p: { vehicle: string; root: string; releasedStatus: string }) => {
      const res = await fetch('/api/fleet/replacements/release-root', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Release failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Release failed');
      return json.data as { remainingRoots: string[]; fullyReleased: boolean };
    },
    onSuccess: (data, p) => {
      toast.success(data.fullyReleased ? `${p.vehicle} released` : `${p.vehicle} no longer covers ${p.root}`);
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      queryClient.invalidateQueries({ queryKey: ['replacement-cover-loads'] });
      queryClient.invalidateQueries({ queryKey: ['replacement-chains'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const onReleaseRoot = useCallback(
    (vehicle: string, root: string, releasedStatus: string) =>
      releaseRootMutation.mutate({ vehicle, root, releasedStatus }),
    [releaseRootMutation],
  );

  // Allocation groups (lg table) — mirrors GroupedAvailabilityTable's category
  // bands. Sorting still applies within each group; groups sort by name with
  // Unallocated last.
  // Per-user persisted collapse state + category order (each login keeps its own layout).
  const { collapsed: collapsedGroups, toggle: toggleGroup, collapseAll, expandAll } = useCollapsedGroups('pool');
  const { data: poolCategories } = usePoolCategories();
  const { applyOrder: applyCategoryOrder, move: moveCategory } = usePoolCategoryOrder();
  const queryClientPool = useQueryClient();

  const groups = useMemo(() => {
    const map = new Map<string, ReplacementVehicle[]>();
    // Seed managed categories so empty ones still render (drop targets).
    for (const c of poolCategories ?? []) map.set(c.name, []);
    for (const v of pageVehicles) {
      const key = v.category?.trim() || UNALLOCATED;
      const list = map.get(key);
      if (list) list.push(v);
      else map.set(key, [v]);
    }
    // Order by the user's saved category order; Unallocated always last.
    const names = [...map.keys()].filter((n) => n !== UNALLOCATED);
    const ordered = applyCategoryOrder(names);
    if (map.has(UNALLOCATED)) ordered.push(UNALLOCATED);
    return ordered.map((name) => [name, map.get(name) ?? []] as PoolGroup);
  }, [pageVehicles, poolCategories, applyCategoryOrder]);

  const orderedCategoryNames = useMemo(
    () => groups.flatMap(([n]) => (n !== UNALLOCATED ? [n] : [])),
    [groups],
  );

  const managedNames = useMemo(
    () => new Set((poolCategories ?? []).flatMap((c) => (c.managed ? [c.name] : []))),
    [poolCategories],
  );

  const createCategory = useCallback(async () => {
    const name = window.prompt('New Replacement Pool category name:')?.trim();
    if (!name) return;
    const res = await fetch('/api/pool-categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error((j as { error?: string }).error || 'Create failed');
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!json.success) { toast.error(json.error || 'Create failed'); return; }
    toast.success(`Category "${name}" created`);
    queryClientPool.invalidateQueries({ queryKey: ['pool-categories'] });
  }, [queryClientPool]);

  // Category pending delete confirmation — ConfirmDialog replaces window.confirm.
  const [pendingCategoryDelete, setPendingCategoryDelete] = useState<PendingCategoryDelete | null>(null);

  const deleteCategory = useCallback(async (name: string) => {
    const res = await fetch(`/api/pool-categories?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error((j as { error?: string }).error || 'Delete failed');
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!json.success) { toast.error(json.error || 'Delete failed'); return; }
    toast.success(`Category "${name}" deleted`);
    queryClientPool.invalidateQueries({ queryKey: ['pool-categories'] });
    queryClientPool.invalidateQueries({ queryKey: ['replacements'] });
  }, [queryClientPool]);

  return (
    <div className="space-y-4 animate-fade-in">
      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
      <PoolDeleteCategoryDialog
        pending={pendingCategoryDelete}
        onClose={() => setPendingCategoryDelete(null)}
        onConfirm={(name) => { void deleteCategory(name); }}
      />
      {/* Assign banner */}
      <PoolAssignBanner assignVehicle={assignVehicle} />

      <PoolStatsCards stats={stats} statsLoading={statsLoading} statusFilter={statusFilter} onFilter={handleStatusFilterChange} />

      <PoolToolbar
        statsLoading={statsLoading}
        isError={isError}
        vehicleCount={vehicles.length}
        canExport={canDo('export')}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenCustody={() => setCustodyOpen(true)}
        statusFilter={statusFilter}
        onStatusFilter={handleStatusFilterChange}
        readyOnly={readyOnly}
        onReadyFilter={(value) => { onFilterChange({ ready: value }); setPage(1); }}
        onReset={() => { onFilterChange({ status: '', ready: false }); setPage(1); }}
        canCreate={canCreate}
        onCreate={() => setCreateOpen(true)}
      />

      <ReplacementHistoryModal isOpen={historyOpen} onClose={() => setHistoryOpen(false)} />
      <CustodySearchModal isOpen={custodyOpen} onClose={() => setCustodyOpen(false)} />
      {swapFor && (
        <AssignReplacementModal
          sourceVehicleNumber={swapFor}
          onClose={() => {
            setSwapFor(null);
            queryClient.invalidateQueries({ queryKey: ['replacements'] });
          }}
        />
      )}

      <CreateVehicleModal
        title="New Vehicle"
        endpoint="/api/fleet/replacements"
        fields={CREATE_FIELDS}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { void refetch(); }}
      />

      {/* List */}
      <PoolListGate isError={isError} isLoading={isLoading} isEmpty={vehicles.length === 0} onRetry={refetch}>
        {view === 'board' && !assignVehicle ? (
          <PoolBoard vehicles={vehicles} />
        ) : (
          <PoolTableCard
            groups={groups}
            pageVehicles={pageVehicles}
            groupControls={{
              collapsedGroups,
              onToggleGroup: toggleGroup,
              orderedCategoryNames,
              managedNames,
              onMoveCategory: moveCategory,
              onRequestDeleteCategory: setPendingCategoryDelete,
            }}
            onCollapseAll={collapseAll}
            onExpandAll={expandAll}
            onCreateCategory={createCategory}
            sort={sort}
            onSort={handleSort}
            row={{
              assignVehicle,
              assigningId,
              onAssign: handleAssign,
              canEdit,
              canAssign,
              onSave: handleSave,
              onSwap: setSwapFor,
              chainFor,
              loadFor,
              onReleaseRoot,
              expandedId,
              onToggleExpanded: setExpandedId,
            }}
            pager={{ page: safePage, pageCount: totalPages, pageSize: PAGE_SIZE, total: vehicles.length, onPage: setPage }}
          />
        )}
      </PoolListGate>
    </div>
  );
}

/** Combined module tabs: pool + availability registers + the shared standby view. */
const COMBINED_TABS: { key: string; label: string }[] = [
  { key: 'pool', label: 'Replacement Pool' },
  ...AVAILABILITY_TABS,
  { key: 'standby', label: 'Standby Vehicle' },
];

function CombinedPageInner() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const rawTab = searchParams.get('tab') ?? 'pool';
  const tab: LocateTab = rawTab === 'pool' || rawTab === 'standby' || isTabKey(rawTab) ? rawTab : 'pool';
  const assignParam = searchParams.get('assign');
  const status = resolvePoolStatus(searchParams.get('status'));
  const ready = searchParams.get('ready') === '1';

  // Universal search — one value for every tab, mirrored to ?q= so a jump to
  // another tab (or a shared link) keeps the plate the user was looking for.
  const { search, onChange: setSearch, navigate } = useUniversalSearch({
    router, tab, assign: assignParam, initial: searchParams.get('q') ?? '', status, ready,
  });

  const handleTabChange = (next: string) => {
    if (next === tab) return;
    navigate({ tab: next });
  };

  const tabLabel = COMBINED_TABS.find((t) => t.key === tab)?.label ?? tab;

  // Table | Board view, persisted per user. SSR-safe init (mirrors cc-view).
  const [view, setView] = useState<ModuleView>(() => {
    if (typeof window === 'undefined') return 'table';
    return (localStorage.getItem('replacements-view') as ModuleView) || 'table';
  });
  const setViewPersist = (v: ModuleView) => {
    setView(v);
    try { localStorage.setItem('replacements-view', v); } catch (e) { console.error('[replacements] persist view failed:', e); }
  };
  // Board view applies to the pool + availability registers; Standby is table-only.
  // Assign mode forces the table (row-click assign flow), so hide the toggle
  // rather than show a "Board" selection that isn't rendering.
  const assigning = tab === 'pool' && Boolean(assignParam);
  const showToggle = (tab === 'pool' || isTabKey(tab)) && !assigning;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader
        eyebrow="Operations"
        title="Vehicle Availability & Replacement"
        description={tabLabel}
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1">
          {COMBINED_TABS.map((t) => {
            const isActive = t.key === tab;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleTabChange(t.key)}
                aria-pressed={isActive}
                className={`interactive shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                  isActive ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:bg-surface-raised/50 hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {showToggle && (
          <div className="shrink-0">
            <ViewToggle view={view} onChange={setViewPersist} />
          </div>
        )}
      </div>

      <UniversalVehicleSearch value={search} onChange={setSearch} currentTab={tab} onJump={handleTabChange} />

      {tab === 'pool' ? (
        <ReplacementPoolPageInner view={view} search={search} statusFilter={status} readyOnly={ready} onFilterChange={navigate} />
      ) : tab === 'standby' ? (
        <StandbyVehicleTab q={search} />
      ) : (
        // key remounts the register per tab so filters reset naturally.
        isTabKey(tab) && <AvailabilityRegister key={tab} tab={tab} view={view} q={search} />
      )}
    </div>
  );
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function ReplacementPoolPage() {
  return (
    <Suspense fallback={null}>
      <CombinedPageInner />
    </Suspense>
  );
}
