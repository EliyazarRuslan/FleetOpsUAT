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
import { reorderAvailability } from '../_lib/slotReorderState';
import { useSlotReorder, type SlotReorderApi } from '../_lib/useSlotReorder';
import SlotPanelFallback from './SlotPanelFallback';
import WideTableScroller from './WideTableScroller';
import AssignReplacementModal from './AssignReplacementModal';
import EditJobModal from './EditJobModal';
import SlotPanelHeader from './slot-table/SlotPanelHeader';
import EmptySlotLine from './slot-table/EmptySlotLine';
import SlotMobileList from './slot-table/SlotMobileList';
import SlotDesktopTable from './slot-table/SlotDesktopTable';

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

/** Drag-to-reorder for the timed slots — null on lanes without a run order. */
function usePanelReorder(
  slotKey: string, date: string, jobs: DetailingJob[], sortActive: boolean,
  needsYouFilter: NeedsYouCategory | null, canEdit: (field: string) => boolean,
) {
  const canReorder = canEdit('slotOrder') || canEdit('timeSlot');
  const availability = reorderAvailability({ slotKey, canReorder, sortActive, needsYouFilter });
  const reorder = useSlotReorder({ slotKey, date, jobs, availability });
  return { ordered: reorder.ordered, api: availability.kind === 'off' ? null : reorder };
}

/** Screen-reader instructions for the grips plus the polite move announcer. */
function ReorderA11y({ reorder }: { reorder: SlotReorderApi | null }) {
  if (!reorder) return null;
  return (
    <>
      <p id={reorder.helpId} className="sr-only">
        Run order. Press Space or Enter on a grip to pick up a job, the arrow keys to move it, Space or Enter to drop it, or Escape to cancel.
      </p>
      <p role="status" className="sr-only">{reorder.announcement}</p>
    </>
  );
}

/**
 * One time-slot panel: light collapsible header, mobile cards, desktop table
 * and the expanded job-detail row. An empty slot collapses to a single line.
 */
export default function SlotTablePanel(props: SlotTablePanelProps) {
  const { slot: sm, date, jobs, booked = jobs.length, ghosts = NO_GHOSTS, detail, isLoading, isError, isFetching, refetch, collapsed, onToggleCollapse, expandedId, setExpandedId, addingSlot, setAddingSlot, setCreateModalSlot, setShowCreateModal, needsYouFilter, handleSave, setSendTarget, invalidateDetailing, headerAction } = props;
  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  const st = usePanelState(jobs);
  const reorder = usePanelReorder(sm.key, date, jobs, st.sort !== null, needsYouFilter, canEdit);
  const label = slotRangeLabel(sm.label);
  const adding = addingSlot === sm.key;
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
    <section id={`slot-section-${sm.key}`} aria-label={label} className="card scroll-mt-20">
      <SlotPanelHeader
        slotKey={sm.key}
        label={label}
        count={booked}
        maxSlots={sm.maxSlots}
        collapsed={collapsed}
        onToggleCollapse={onToggleCollapse}
        allColumns={st.allColumns}
        onToggleColumns={() => st.setAllColumns(!st.allColumns)}
        headerAction={headerAction}
      />
      <ReorderA11y reorder={reorder.api} />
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
                onAddJob={() => { setCreateModalSlot(sm.key); setShowCreateModal(true); }}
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
