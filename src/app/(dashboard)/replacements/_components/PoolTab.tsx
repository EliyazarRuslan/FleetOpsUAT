'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import SaveBar from '@/components/ui/SaveBar';
import TablePager from '@/components/ui/TablePager';
import { fmtCount } from '@/lib/format/number';
import CreateVehicleModal from '@/components/fleet/CreateVehicleModal';
import CustodySearchModal from '@/components/replacements/CustodySearchModal';
import PoolBoard from '@/components/replacements/PoolBoard';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import type { ModuleView } from '@/components/replacements/ViewToggle';
import CollapseAllButton from '@/components/vehicle-availability/CollapseAllButton';
import CreateCategoryButton from '@/components/vehicle-availability/CreateCategoryButton';
import ReplacementsTabFrame from '@/components/vehicle-availability/ReplacementsTabFrame';
import AssignReplacementModal from '@/app/(dashboard)/command-center/_components/AssignReplacementModal';
import { POOL_CREATE_FIELDS } from '../_lib/poolFields';
import type { ReplacementUrlState } from '../_lib/replacementsUrl';
import { usePoolAssign, usePoolCategoryDelete, usePoolEdits, usePoolQuery, usePoolRelease } from '../_lib/usePoolData';
import { usePoolView } from '../_lib/usePoolView';
import LoadingSkeleton from './LoadingSkeleton';
import PoolAssignBanner from './PoolAssignBanner';
import PoolDeleteCategoryDialog, { type PendingCategoryDelete } from './PoolDeleteCategoryDialog';
import PoolDetailDrawer from './PoolDetailDrawer';
import PoolStatsCards from './PoolStatsCards';
import PoolTableCard from './PoolTableCard';
import { PoolFilters, PoolTools } from './PoolToolbar';
import type { PoolRowContext } from './poolTypes';

const EMPTY_STATS = { total: 0, available: 0, replacementOut: 0, workshop: 0, reserved: 0, shortTerm: 0 };

interface PoolTabProps {
  view: ModuleView;
  search: string;
  /** The universal search control, shown in the toolbar. */
  searchControl?: ReactNode;
  statusFilter: string;
  readyOnly: boolean;
  onFilterChange: (patch: Partial<ReplacementUrlState>) => void;
  /** `?assign=<plate>`: pick a pool vehicle to cover this contract vehicle. */
  assignVehicle: string | null;
}

/** Pool modals: history, custody, swap, create vehicle, delete category. */
function usePoolDialogs() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [custodyOpen, setCustodyOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Swap flow: assign a new cover for the contract vehicle this row covers.
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingCategoryDelete | null>(null);
  return { historyOpen, setHistoryOpen, custodyOpen, setCustodyOpen, createOpen, setCreateOpen, swapFor, setSwapFor, pendingDelete, setPendingDelete };
}

/**
 * Replacement pool tab on the shared Replacements tab frame: KPI strip,
 * toolbar (search · status · ready to return · new vehicle · export ·
 * history & custody), grouped table or board — both open the detail drawer —
 * and the pager.
 */
export default function PoolTab({ view, search, searchControl, statusFilter, readyOnly, onFilterChange, assignVehicle }: PoolTabProps) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const queryClient = useQueryClient();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const dialogs = usePoolDialogs();

  const query = usePoolQuery(statusFilter, search);
  const { edits, canEdit, canCreate, canAssign, canExport } = usePoolEdits();
  const leaveAssign = useCallback(() => router.replace('/replacements'), [router]);
  const { onAssign, assigningId } = usePoolAssign(assignVehicle, leaveAssign);
  const onReleaseRoot = usePoolRelease();
  const deleteCategory = usePoolCategoryDelete();
  const pool = usePoolView(query.data?.data, readyOnly, `${search}|${statusFilter}|${readyOnly}`);
  const { bands } = pool;

  const row: PoolRowContext = {
    assignVehicle, assigningId, onAssign, canEdit, canAssign, onSave: edits.stage, onSwap: dialogs.setSwapFor,
    chainFor: pool.chainFor, loadFor: pool.loadFor, onReleaseRoot, expandedId, onToggleExpanded: setExpandedId,
  };
  const showBoard = view === 'board' && !assignVehicle;
  const filters = { status: statusFilter, ready: readyOnly };

  return (
    <ReplacementsTabFrame
      overlays={
        <>
          <SaveBar count={edits.count} saving={edits.saving} error={edits.error} onSave={edits.save} onDiscard={edits.discard} />
          <PoolDeleteCategoryDialog pending={dialogs.pendingDelete} onClose={() => dialogs.setPendingDelete(null)} onConfirm={(name) => { void deleteCategory(name); }} />
          <PoolAssignBanner assignVehicle={assignVehicle} />
          <ReplacementHistoryModal isOpen={dialogs.historyOpen} onClose={() => dialogs.setHistoryOpen(false)} />
          <CustodySearchModal isOpen={dialogs.custodyOpen} onClose={() => dialogs.setCustodyOpen(false)} />
          {dialogs.swapFor && (
            <AssignReplacementModal
              sourceVehicleNumber={dialogs.swapFor}
              onClose={() => { dialogs.setSwapFor(null); void queryClient.invalidateQueries({ queryKey: ['replacements'] }); }}
            />
          )}
          <CreateVehicleModal title="Add replacement vehicle" endpoint="/api/fleet/replacements" fields={POOL_CREATE_FIELDS} open={dialogs.createOpen} onClose={() => dialogs.setCreateOpen(false)} onCreated={() => { void query.refetch(); }} />
          <PoolDetailDrawer vehicles={pool.vehicles} row={row} />
        </>
      }
      stats={<PoolStatsCards stats={query.data?.stats ?? EMPTY_STATS} statsLoading={query.isPending} statusFilter={statusFilter} onFilter={(status) => onFilterChange({ ...filters, status })} />}
      search={searchControl}
      filters={
        <PoolFilters
          statusFilter={statusFilter}
          onStatusFilter={(status) => onFilterChange({ ...filters, status })}
          readyOnly={readyOnly}
          onReadyFilter={(ready) => onFilterChange({ ...filters, ready })}
          onReset={() => onFilterChange({ status: '', ready: false })}
        />
      }
      summary={query.isPending ? 'Loading vehicles…' : fmtCount(pool.vehicles.length, 'matching vehicle')}
      actions={canCreate && <Button variant="primary" size="sm" onClick={() => dialogs.setCreateOpen(true)}>+ New vehicle</Button>}
      exportAction={<ExportButton size="sm" items={[{ type: 'replacements', label: 'Replacement pool' }]} disabled={!canExport} title={canExport ? undefined : 'Not permitted for your role'} />}
      tools={<PoolTools readyOnly={readyOnly} onOpenHistory={() => dialogs.setHistoryOpen(true)} onOpenCustody={() => dialogs.setCustodyOpen(true)} />}
      tableTools={showBoard ? undefined : (
        <>
          <CreateCategoryButton scope="pool" />
          <CollapseAllButton
            allCollapsed={bands.groups.length > 0 && bands.groups.every(([name]) => bands.collapsed.has(name))}
            onCollapseAll={() => bands.collapseAll(bands.groups.map(([name]) => name))}
            onExpandAll={bands.expandAll}
          />
        </>
      )}
      query={query}
      isEmpty={pool.vehicles.length === 0}
      empty={{ title: 'No vehicles match your filters', description: 'Try clearing the search or selecting a different status.' }}
      skeleton={<LoadingSkeleton />}
      pager={showBoard ? undefined : (
        <TablePager page={pool.paged.page} pageCount={pool.paged.pageCount} pageSize={pool.paged.pageSize} total={pool.paged.total} noun="vehicle" onPage={pool.paged.setPage} />
      )}
    >
      {showBoard ? (
        <div className="p-3"><PoolBoard vehicles={pool.vehicles} onOpen={setExpandedId} /></div>
      ) : (
        <PoolTableCard
          groups={bands.groups}
          pageVehicles={pool.paged.rows}
          groupControls={{
            collapsedGroups: bands.collapsed,
            onToggleGroup: bands.toggle,
            orderedCategoryNames: bands.orderedCategoryNames,
            managedNames: bands.managedNames,
            onMoveCategory: bands.move,
            onRequestDeleteCategory: dialogs.setPendingDelete,
          }}
          sort={pool.sort}
          onSort={pool.onSort}
          row={row}
        />
      )}
    </ReplacementsTabFrame>
  );
}
