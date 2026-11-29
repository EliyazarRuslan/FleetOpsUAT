'use client';

import { useState } from 'react';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';

import type { DetailingJob, GhostJob, SendTarget } from '../_lib/types';
import { s } from '../_lib/constants';
import { nextSort, sortJobs, type SortColumn, type SortState } from '../_lib/sortJobs';
import { slotPanelState } from '../_lib/slotPanelState';
import { slotRangeLabel } from '../_lib/slotLabel';
import { filterNeedsYouRows } from '../_lib/kpiFocus';
import { panelReorderAvailability, panelRunOrderRows } from '../_lib/panelRunOrder';
import { useSlotReorder } from '../_lib/useSlotReorder';
import RunOrderA11y from './run-order/RunOrderA11y';
import SlotPanelFallback from './SlotPanelFallback';
import WideTableScroller from './WideTableScroller';
import AssignReplacementModal from './AssignReplacementModal';
import EditJobModal from './EditJobModal';
import SlotPanelHeader from './slot-table/SlotPanelHeader';
import EmptySlotLine from './slot-table/EmptySlotLine';
import SlotMobileList from './slot-table/SlotMobileList';
import SlotDesktopTable from './slot-table/SlotDesktopTable';
import { STANDARD_SLOT_LAYOUT, type SlotTableLayout } from './slot-table/slotColumns';

const NO_GHOSTS: GhostJob[] = [];

interface SlotMeta { key: string; label: string; maxSlots?: number }

interface SlotTablePanelProps {
  slot: SlotMeta;
  /** Position among the board's panels (kept for callers; no longer shown). */
  slotIndex?: number;
  date: string;
  jobs: DetailingJob[];
  /** Booked count for the capacity readout (every non-cancelled job of the
   *  day in this lane, incl. done ones). Defaults to the visible rows. */
  booked?: number;
  /** Carried-forward tombstones whose ORIGINAL slot is this panel. */
  ghosts?: GhostJob[];
  detail: { pics: string[] } | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  addingSlot: string | null;
  setAddingSlot: (slot: string | null) => void;
  setCreateModalSlot: (slot: string | undefined) => void;
  setShowCreateModal: (show: boolean) => void;
  needsYouFilter: NeedsYouCategory | null;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  invalidateDetailing: () => void;
  /** Extra control rendered in the section header, beside the capacity
   *  control (e.g. the Breakdown panel's Main SRT nomination button). */
  headerAction?: React.ReactNode;
  /** The board's Job PIC filter or search is on. The cross-day Breakdown
   *  lane's run order is shared across boards, so it pauses while the list
   *  is partial; the timed slots stay subset-safe. */
  listFiltered?: boolean;
  /** Saved table views (page-level, shared by every panel); absent = Standard. */
  layout?: SlotTableLayout;
  /** Header "Add to slot" opens Add job preset to this lane (detailing canCreate). */
  canAdd?: boolean;
}

/** Panel-local UI state: sort, column mode, and the two modals. */
function usePanelState(jobs: DetailingJob[]) {
  const [assignTarget, setAssignTarget] = useState<{ vehicle: string; jobId: string } | null>(null);
  const [editJob, setEditJob] = useState<DetailingJob | null>(null);
  const [allColumns, setAllColumns] = useState(false);
  // Per-panel column sort; null = the board's own slot_order.
  const [sort, setSort] = useState<SortState | null>(null);
  const onSort = (column: SortColumn) => setSort((current) => nextSort(current, column));
  // Cover history for every job's contract vehicle — one batched read per
  // panel, so the Repl. vehicle cell can flag "3rd replacement" without an N+1.
  const chains = useChainSummaries(jobs.map((j) => s(j.vehicleNumber)));
  const onAssign = (j: DetailingJob) => setAssignTarget({ vehicle: s(j.vehicleNumber), jobId: j.id });
  return { assignTarget, setAssignTarget, editJob, setEditJob, allColumns, setAllColumns, sort, onSort, chains, onAssign };
}

/** Drag-to-reorder for the timed slots and the cross-day Breakdown lane —
 *  null on lanes without a run order. */
function usePanelReorder(input: {
  slotKey: string; date: string; jobs: DetailingJob[]; sortActive: boolean;
  needsYouFilter: NeedsYouCategory | null; listFiltered: boolean; canEdit: (field: string) => boolean;
}) {
  const canReorder = input.canEdit('slotOrder') || input.canEdit('timeSlot');
  const rows = panelRunOrderRows(input.slotKey, input.jobs);
  const availability = panelReorderAvailability({ ...input, canReorder });
  const reorder = useSlotReorder({ slotKey: input.slotKey, date: input.date, jobs: rows, availability });
  return { ordered: reorder.ordered, api: availability.kind === 'off' ? null : reorder };
}

/**
 * One time-slot panel: light collapsible header, mobile cards, desktop table
 * and the expanded job-detail row. An empty slot collapses to a single line.
 */
export default function SlotTablePanel(props: SlotTablePanelProps) {
  const { slot: sm, date, jobs, booked = jobs.length, ghosts = NO_GHOSTS, detail, isLoading, isError, isFetching, refetch, collapsed, onToggleCollapse, expandedId, setExpandedId, addingSlot, setAddingSlot, setCreateModalSlot, setShowCreateModal, needsYouFilter, handleSave, setSendTarget, invalidateDetailing, headerAction, listFiltered = false, layout = STANDARD_SLOT_LAYOUT, canAdd = false } = props;
  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  const st = usePanelState(jobs);
  const reorder = usePanelReorder({ slotKey: sm.key, date, jobs, sortActive: st.sort !== null, needsYouFilter, listFiltered, canEdit });
  const label = slotRangeLabel(sm.label);
  const adding = addingSlot === sm.key;
  const openCreate = () => { setCreateModalSlot(sm.key); setShowCreateModal(true); };
  // First-load skeleton / error, empty lane, or the real table.
  const panelState = slotPanelState({ hasDetail: Boolean(detail), isLoading, isError, jobCount: jobs.length, ghostCount: ghosts.length, adding });

  if (panelState === 'empty') {
    if (needsYouFilter) return null;
    return (
      <div id={`slot-section-${sm.key}`} className="scroll-mt-20">
        <EmptySlotLine slotKey={sm.key} label={label} maxSlots={sm.maxSlots} booked={booked} onAdd={() => setAddingSlot(sm.key)} headerAction={headerAction} />
      </div>
    );
  }

  // An active Needs-you chip hides the rows it doesn't count; a lane with
  // none left drops off the board until the chip is cleared.
  // Run order (with any just-dropped move) → column sort → Needs-you filter.
  const rows = filterNeedsYouRows(sortJobs(reorder.ordered, st.sort), sm.key, needsYouFilter);
  if (needsYouFilter && rows.length === 0 && !adding) return null;
  return (
    <section id={`slot-section-${sm.key}`} aria-label={label} className="cc-panel scroll-mt-20">
      <SlotPanelHeader
        slotKey={sm.key}
        label={label}
        count={booked}
        maxSlots={sm.maxSlots}
        collapsed={collapsed}
        onToggleCollapse={onToggleCollapse}
        allColumns={st.allColumns}
        // A saved view decides the columns; the toggle is Standard's.
        onToggleColumns={layout.fixed ? undefined : () => st.setAllColumns(!st.allColumns)}
        headerAction={headerAction}
        onAdd={canAdd ? openCreate : undefined}
      />
      <RunOrderA11y api={reorder.api} />
      {!collapsed && (
        <div id={`slot-panel-${sm.key}`}>
          {panelState !== 'table' ? (
            <SlotPanelFallback state={panelState} isFetching={isFetching} refetch={refetch} />
          ) : (
            <WideTableScroller className="rounded-b-lg" label={`${label} jobs`}>
              <SlotMobileList
                slotKey={sm.key}
                rows={rows}
                expandedId={expandedId}
                setExpandedId={setExpandedId}
                needsYouFilter={needsYouFilter}
                chains={st.chains}
                canEdit={canEdit}
                onAddJob={openCreate}
                onAssign={st.onAssign}
                handleSave={handleSave}
                setSendTarget={setSendTarget}
                reorder={reorder.api}
              />
              <SlotDesktopTable
                slotKey={sm.key}
                slotLabel={sm.label}
                maxSlots={sm.maxSlots}
                date={date}
                rows={rows}
                jobCount={booked}
                ghosts={ghosts}
                allColumns={st.allColumns}
                sort={st.sort}
                onSort={st.onSort}
                adding={adding}
                onCloseAdding={() => setAddingSlot(null)}
                onCreated={invalidateDetailing}
                expandedId={expandedId}
                setExpandedId={setExpandedId}
                needsYouFilter={needsYouFilter}
                chains={st.chains}
                onEdit={st.setEditJob}
                onAssign={st.onAssign}
                handleSave={handleSave}
                setSendTarget={setSendTarget}
                reorder={reorder.api}
                layout={layout}
              />
            </WideTableScroller>
          )}
        </div>
      )}

      {st.assignTarget && (
        <AssignReplacementModal
          sourceVehicleNumber={st.assignTarget.vehicle}
          detailingJobId={st.assignTarget.jobId}
          defaultReason="SERVICING"
          onClose={() => st.setAssignTarget(null)}
        />
      )}
      {st.editJob && <EditJobModal job={st.editJob} onClose={() => st.setEditJob(null)} onSaved={invalidateDetailing} />}
    </section>
  );
}
