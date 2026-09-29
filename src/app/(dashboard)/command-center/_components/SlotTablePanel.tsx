'use client';

import { Fragment, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import EditCell from '@/components/command-center/EditCell';
import { useEditableFields } from '@/hooks/useEditableFields';
import EditArea from '@/components/command-center/EditArea';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import { jobMatchesNeedsYou, type NeedsYouCategory } from '@/components/command-center/needsYou';

import type { DetailingJob, GhostJob, SendTarget } from '../_lib/types';
import {
  STATUS_OPTIONS,
  STATUS_LABEL,
  STATUS_TONE,
  TASK_ROW,
  statusTintClass,
  s,
} from '../_lib/constants';
import { normalizeWorkshopScopes, photoCaptionMap, withChecklistCaptions, workshopScopesKey } from '../_lib/workshopScopes';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import { nextSort, sortJobs, type SortColumn, type SortState } from '../_lib/sortJobs';
import SortableTh from './SortableTh';
import SlotCapacityControl from './SlotCapacityControl';
import SlotPanelFallback from './SlotPanelFallback';
import { slotPanelState } from '../_lib/slotPanelState';
import TimeCell from '@/components/command-center/TimeCell';
import WorkshopScopeEditor from './WorkshopScopeEditor';
import JobDetailExpanded from './JobDetailExpanded';
import WideTableScroller from './WideTableScroller';
import PicCell from './PicCell';
import FieldRow from './FieldRow';
import NewJobForm from './NewJobForm';
import AssignReplacementModal from './AssignReplacementModal';
import ChainChip from '@/components/replacements/ChainChip';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import EditJobModal from './EditJobModal';
import RemoveReplacementButton from './RemoveReplacementButton';
import CurrentMileageCell from './job-detail/CurrentMileageCell';

interface SlotMeta { key: string; label: string; maxSlots?: number }

interface SlotTablePanelProps {
  slot: SlotMeta;
  slotIndex: number;
  date: string;
  jobs: DetailingJob[];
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
   *  control (e.g. the Breakdown panel's No. 1 SRT nomination button). */
  headerAction?: React.ReactNode;
}

/**
 * One full time-slot panel: dark header, mobile cards, desktop table, and the
 * expanded job-detail row when a job is selected. Rendered once per timed slot.
 */
// react-doctor-disable-next-line react-doctor/no-giant-component -- single-slot panel renders coupled header + cards + table + detail-row; splitting would re-duplicate job iteration logic
export default function SlotTablePanel({
  slot,
  slotIndex,
  date,
  jobs,
  ghosts = [],
  detail,
  isLoading,
  isError,
  isFetching,
  refetch,
  collapsed,
  onToggleCollapse,
  expandedId,
  setExpandedId,
  addingSlot,
  setAddingSlot,
  setCreateModalSlot,
  setShowCreateModal,
  needsYouFilter,
  handleSave,
  setSendTarget,
  invalidateDetailing,
  headerAction,
}: SlotTablePanelProps) {
  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  const sm = slot;
  const getFresh = useFreshRegistry();
  const [assignTarget, setAssignTarget] = useState<{ vehicle: string; jobId: string } | null>(null);
  const [editJob, setEditJob] = useState<DetailingJob | null>(null);
  const [allColumns, setAllColumns] = useState(false);
  // Per-panel column sort; null = the board's own slot_order.
  const [sort, setSort] = useState<SortState | null>(null);
  const onSort = (column: SortColumn) => setSort((current) => nextSort(current, column));
  const rows = sortJobs(jobs, sort);
  // Cover history for every job's contract vehicle — one batched read per
  // panel, so the REPL. VEHICLE cell can flag "3rd replacement" without an N+1.
  const chains = useChainSummaries(jobs.map((j) => s(j.vehicleNumber)));
  // First-load skeleton / error, empty lane, or the real table.
  const panelState = slotPanelState({
    hasDetail: Boolean(detail),
    isLoading,
    isError,
    jobCount: jobs.length,
    ghostCount: ghosts.length,
    adding: addingSlot === sm.key,
  });

  return (
    <div id={`slot-section-${sm.key}`} className="scroll-mt-20">
      {/* Section header — dark bg, white text, collapsible. The capacity
          control sits beside the collapse button, not inside it. */}
      <div
        className={`flex w-full items-center justify-between gap-3 rounded-t-md bg-[var(--color-band-bg)] px-4 py-2.5 text-[var(--color-band-fg)] border border-neutral-200 border-b-[3px] border-b-[var(--color-primary)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-controls={`slot-panel-${sm.key}`}
          className="interactive flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/60"
        >
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <span className="font-mono text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            {String(slotIndex + 1).padStart(2, '0')}
          </span>
          <h2 className="font-display text-sm font-semibold tracking-tight">{sm.label}</h2>
        </button>
        {headerAction}
        <button
          type="button"
          aria-label={`Show ${allColumns ? 'essential' : 'all'} columns for ${sm.label}`}
          aria-pressed={allColumns}
          onClick={() => setAllColumns(!allColumns)}
          className="interactive hidden min-h-9 shrink-0 rounded-md border border-current/30 px-3 text-xs font-medium md:inline-flex md:items-center"
        >
          {allColumns ? 'Essential columns' : 'All columns'}
        </button>
        <SlotCapacityControl slotKey={sm.key} slotLabel={sm.label} count={jobs.length} max={sm.maxSlots} />
      </div>

      {!collapsed && (
        <div id={`slot-panel-${sm.key}`}>
          {panelState !== 'table' ? (
            <SlotPanelFallback
              state={panelState}
              isFetching={isFetching}
              refetch={refetch}
              onAdd={() => setAddingSlot(sm.key)}
            />
          ) : (
            <WideTableScroller
              className="border border-t-0 border-neutral-200 rounded-b-xl bg-white"
              label={`${sm.label} jobs`}
            >
              {/* ── Mobile card view ── */}
              <div className="md:hidden divide-y divide-neutral-100">
                {/* Mobile add job button */}
                <div className="px-4 py-2 bg-neutral-50/60 flex justify-end">
                  <button
                    type="button"
                    onClick={() => { setCreateModalSlot(sm.key); setShowCreateModal(true); }}
                    className="flex items-center gap-1.5 rounded-lg bg-charcoal px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700 transition-colors"
                  >
                    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    Add Job
                  </button>
                </div>
                {rows.map((j) => {
                  const isExpanded = expandedId === j.id;
                  const isMatch = !needsYouFilter || jobMatchesNeedsYou(j, sm.key, needsYouFilter);
                  const freshCls = glowClass(getFresh('detailing', j.id));
                  return (
                    <div key={j.id} className={freshCls}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : j.id)}
                        aria-expanded={isExpanded}
                        className={`w-full text-left px-4 py-3 transition-colors ${
                          needsYouFilter && !isMatch ? 'opacity-30' : ''
                        } ${
                          needsYouFilter && isMatch ? 'bg-red-50/40' : ''
                        } ${TASK_ROW[s(j.taskStatus)] ?? 'hover:bg-neutral-50/50'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-charcoal text-sm">{s(j.vehicleNumber) || '—'}</p>
                              {s(j.taskStatus) && (
                                <StatusBadge tone={s(j.taskStatus) === 'DONE' ? 'success' : 'warning'} size="sm">
                                  {s(j.taskStatus) === 'DONE' ? 'Done' : 'To Do'}
                                </StatusBadge>
                              )}
                            </div>
                            <p className="text-xs text-neutral-500 mt-0.5 truncate">
                              {s(j.company) || '—'}
                              {s(j.jobPic) && <span className="text-neutral-400"> · Job PIC {s(j.jobPic)}</span>}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <StatusBadge tone={STATUS_TONE[j.status] ?? 'neutral'} size="sm">
                              {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                            </StatusBadge>
                            <svg className={`size-4 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                          </div>
                        </div>
                        {(s(j.pickUpBy) || s(j.replacementVehicle)) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-2">
                            {/* Value chips — same shell, tone carries the meaning.
                                Casing stays as entered so plates/names read true. */}
                            {s(j.pickUpBy) && (
                              <span className="inline-flex items-center rounded-full border border-transparent bg-[var(--status-neutral-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-neutral-fg)]">
                                Pickup: {s(j.pickUpBy)}
                              </span>
                            )}
                            {s(j.replacementVehicle) && (
                              <span className="chip-info inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium">
                                Repl: {s(j.replacementVehicle)}
                              </span>
                            )}
                          </div>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="bg-neutral-50/60 border-t border-neutral-100 px-4 py-3 space-y-3">
                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <FieldRow label="Status">
                              <select
                                value={j.status}
                                onChange={(e) => handleSave(j.id, 'status', e.target.value)}
                                className={`h-9 w-full rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${statusTintClass(j.status)}`}
                              >
                                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            </FieldRow>
                            <FieldRow label="Replacement">
                              {s(j.replacementVehicle) ? (
                                <span className="inline-flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                  <ChainChip root={s(j.vehicleNumber)} summary={chains.get(s(j.vehicleNumber).toUpperCase())} />
                                  <RemoveReplacementButton
                                    replacementVehicle={s(j.replacementVehicle)}
                                    sourceVehicleNumber={s(j.vehicleNumber)}
                                  />
                                </span>
                              ) : j.replacementDecision === 'NONE' ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-500">
                                    No
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleSave(j.id, 'replacementDecision', '')}
                                    className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-charcoal hover:underline"
                                    aria-label={`Undo no-replacement decision for ${s(j.vehicleNumber) || 'job'}`}
                                  >
                                    undo
                                  </button>
                                </span>
                              ) : j.replacementDecision === 'NEEDED' ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setAssignTarget({ vehicle: s(j.vehicleNumber), jobId: j.id })}
                                    disabled={!s(j.vehicleNumber)}
                                    className="interactive inline-flex h-6 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                                    title="Assign replacement vehicle"
                                    aria-label={`Assign replacement vehicle for ${s(j.vehicleNumber) || 'job'}`}
                                  >
                                    <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                    </svg>
                                    Assign
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSave(j.id, 'replacementDecision', '')}
                                    className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-charcoal hover:underline"
                                    aria-label={`Undo replacement-needed decision for ${s(j.vehicleNumber) || 'job'}`}
                                  >
                                    undo
                                  </button>
                                </span>
                              ) : (
                                <span className="inline-flex overflow-hidden rounded-md border border-neutral-200">
                                  <button
                                    type="button"
                                    onClick={() => handleSave(j.id, 'replacementDecision', 'NEEDED')}
                                    disabled={!s(j.vehicleNumber)}
                                    className="interactive inline-flex h-6 items-center px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40"
                                    title="Replacement vehicle needed"
                                    aria-label={`Replacement needed for ${s(j.vehicleNumber) || 'job'}`}
                                  >
                                    Yes
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSave(j.id, 'replacementDecision', 'NONE')}
                                    disabled={!s(j.vehicleNumber)}
                                    className="interactive inline-flex h-6 items-center border-l border-neutral-200 px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal"
                                    title="No replacement needed"
                                    aria-label={`No replacement needed for ${s(j.vehicleNumber) || 'job'}`}
                                  >
                                    No
                                  </button>
                                </span>
                              )}
                            </FieldRow>
                            <FieldRow label="Repl. Model">
                              <span className="text-xs text-neutral-700">
                                {s(j.replacementVehicleModel) || <span className="text-neutral-300">-</span>}
                              </span>
                            </FieldRow>
                            <FieldRow label="Repl. Location">
                              <span className="text-xs text-neutral-700">
                                {s(j.rplVehLocation) || <span className="text-neutral-300">-</span>}
                              </span>
                            </FieldRow>
                            <div className="col-span-2">
                              <FieldRow label="Workshop & Job Scope">
                                <WorkshopScopeEditor
                                  key={`${j.id}-${workshopScopesKey(j.workshopScopes)}`}
                                  jobId={j.id}
                                  pairs={j.workshopScopes ?? []}
                                  legacyWorkshop={s(j.sendToWorkshop)}
                                  legacyScope={s(j.jobScope)}
                                  onSave={handleSave}
                                  canEditScopes={canEdit('workshopScopes')}
                                  onSendJob={(pair, idx) => setSendTarget({ job: j, timeSlot: sm.key, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — '), pairIndex: idx, currentCcr: pair.ccr })}
                                  onReadyToReturn={() => handleSave(j.id, 'status', 'READY_RETURN')}
                                  assignBlockedReason={sm.key === 'BREAKDOWN' ? null : ccrAssignBlockReason(j.replacementDecision, j.replacementVehicle)}
                                  assignLabel={sm.key === 'BREAKDOWN' ? 'SRT' : 'CCR'}
                                  scopeCategory={sm.key === 'BREAKDOWN' ? 'RECOVERY' : 'DETAILING'}
                                />
                              </FieldRow>
                            </div>
                            <FieldRow label="Job PIC">
                              <EditCell value={s(j.jobPic)} jobId={j.id} field="jobPic" disabled={!canEdit('jobPic')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Vehicle Model">
                              <EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" disabled={!canEdit('vehicleModel')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Job Time">
                              <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" disabled={!canEdit('jobTime')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Return By">
                              <EditCell value={s(j.retBy)} jobId={j.id} field="retBy" disabled={!canEdit('retBy')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Back to Back">
                              <EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" disabled={!canEdit('backToBack')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Attended By">
                              <span className="text-xs text-neutral-700">
                                {s(j.attendedBy) || <span className="text-neutral-300">-</span>}
                              </span>
                            </FieldRow>
                            <FieldRow label="Current Mileage">
                              <CurrentMileageCell job={j} />
                            </FieldRow>
                            <FieldRow label="Customer Name">
                              <EditCell value={s(j.username)} jobId={j.id} field="username" disabled={!canEdit('username')} onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Customer Contact">
                              <EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" disabled={!canEdit('contactNumber')} onSave={handleSave} />
                            </FieldRow>
                            <div className="col-span-2">
                              <FieldRow label="Address">
                                <EditCell value={s(j.address)} jobId={j.id} field="address" disabled={!canEdit('address')} onSave={handleSave} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label="Remarks">
                                <EditArea value={s(j.remarks)} jobId={j.id} field="remarks" disabled={!canEdit('remarks')} onSave={handleSave} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label="Veh Repl Remarks">
                                <EditArea value={s(j.vehReplRemarks)} jobId={j.id} field="vehReplRemarks" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label={(j.photoUrls ?? []).length > 0 ? `Attachment · ${(j.photoUrls ?? []).length}` : 'Attachment'}>
                                <AttachmentGrid urls={j.photoUrls ?? []} captions={withChecklistCaptions(photoCaptionMap(j.workshopScopes), j.checklistPhotos)} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label="CCR/SRT Progress">
                                <ScopeProgress jobId={j.id} workshopScopes={j.workshopScopes ?? []} />
                              </FieldRow>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* ── Desktop table view (md+) ── */}
              <table
                data-columns={allColumns ? 'all' : 'essential'}
                className={`hidden md:table w-full text-xs [&>thead>tr>th]:table-cell [&>tbody>tr>td]:table-cell ${allColumns ? '' : '[&>thead>tr>:nth-child(3)]:hidden [&>tbody>tr>:nth-child(3)]:hidden [&>thead>tr>:nth-child(5)]:hidden [&>tbody>tr>:nth-child(5)]:hidden [&>thead>tr>:nth-child(7)]:hidden [&>tbody>tr>:nth-child(7)]:hidden [&>thead>tr>:nth-child(10)]:hidden [&>tbody>tr>:nth-child(10)]:hidden [&>thead>tr>:nth-child(11)]:hidden [&>tbody>tr>:nth-child(11)]:hidden'}`}
              >
                <caption className="px-3 py-2 text-left text-xs text-neutral-500">
                  {allColumns ? 'All columns' : 'Essential columns'} · Select a vehicle row for full job details.
                </caption>
                <thead>
                  <tr className="bg-neutral-50/80">
                    <SortableTh column="jobPic" label="Job PIC" sort={sort} onSort={onSort} className="w-28" />
                    <SortableTh column="vehicleNumber" label="Vehicle" sort={sort} onSort={onSort} className="w-32" />
                    <SortableTh column="company" label="Company" sort={sort} onSort={onSort} />
                    <SortableTh column="jobScope" label="Job Scope" sort={sort} onSort={onSort} className="hidden lg:table-cell" />
                    <SortableTh column="workshop" label="Workshop" sort={sort} onSort={onSort} className="hidden lg:table-cell" />
                    <SortableTh column="ccr" label="CCR/SRT" sort={sort} onSort={onSort} className="hidden lg:table-cell" />
                    <SortableTh column="address" label="Address" sort={sort} onSort={onSort} className="hidden xl:table-cell" />
                    <SortableTh column="jobTime" label="Job Time" sort={sort} onSort={onSort} className="hidden w-20 lg:table-cell" />
                    <SortableTh column="replacementVehicle" label="Repl. Vehicle" sort={sort} onSort={onSort} className="hidden w-40 lg:table-cell" />
                    <SortableTh column="remarks" label="Remarks" sort={sort} onSort={onSort} className="hidden xl:table-cell" />
                    <SortableTh column="vehReplRemarks" label="Veh Repl Remarks" sort={sort} onSort={onSort} className="hidden xl:table-cell" />
                    <SortableTh column="status" label="Status" sort={sort} onSort={onSort} className="w-24" />
                    <th className="label-th relative w-8 p-3 text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {addingSlot === sm.key && (
                    <NewJobForm
                      date={date}
                      timeSlot={sm.key}
                      currentCount={jobs.length}
                      maxSlots={sm.maxSlots}
                      onClose={() => setAddingSlot(null)}
                      onCreated={invalidateDetailing}
                    />
                  )}
                  {rows.map((j) => {
                    const isExpanded = expandedId === j.id;
                    const isMatch = !needsYouFilter || jobMatchesNeedsYou(j, sm.key, needsYouFilter);
                    const freshCls = glowClass(getFresh('detailing', j.id));
                    return (
                      <Fragment key={j.id}>
                        <tr
                          className={`cursor-pointer transition-colors ${freshCls} ${
                            needsYouFilter && !isMatch ? 'opacity-30' : ''
                          } ${
                            needsYouFilter && isMatch ? 'bg-red-50/40' : ''
                          } ${TASK_ROW[s(j.taskStatus)] ?? (isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50')}`}
                          onClick={() => setExpandedId(isExpanded ? null : j.id)}
                        >
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <PicCell value={s(j.jobPic)} />
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-1.5">
                              <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                              <span className="min-w-0 leading-tight">
                                <span className="block text-sm font-semibold text-charcoal">{s(j.vehicleNumber) || '—'}</span>
                                {s(j.vehicleModel) && (
                                  <span className="block max-w-[120px] truncate text-xs text-neutral-400" title={s(j.vehicleModel)}>
                                    {s(j.vehicleModel)}
                                  </span>
                                )}
                                {(j.carriedCount ?? 0) > 0 && (
                                  <span
                                    className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label ${
                                      (j.carriedCount ?? 0) >= 2 ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' : 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
                                    }`}
                                    title={`Not taken since ${j.carriedFromDate ?? 'its original day'} — carried forward ${j.carriedCount} time${(j.carriedCount ?? 0) > 1 ? 's' : ''}`}
                                  >
                                    Carried · Day {(j.carriedCount ?? 0) + 1}
                                  </span>
                                )}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-[180px] px-3 py-2.5 text-neutral-600" title={s(j.company)}>
                            <span className="block truncate">{s(j.company) || <span className="text-neutral-300">—</span>}</span>
                            {s(j.username) && (
                              <span className="mt-0.5 block max-w-[170px] truncate text-xs text-neutral-400" title={s(j.username)}>
                                {s(j.username)}
                              </span>
                            )}
                          </td>
                          {/* Job Scope — one line per pair, same sequence as the Workshop column */}
                          <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2.5 text-neutral-600 lg:table-cell">
                            {(() => {
                              const scPairs = normalizeWorkshopScopes(j.workshopScopes);
                              if (scPairs.length === 0) return s(j.jobScope) || '—';
                              return (
                                <div className="space-y-0.5">
                                  {scPairs.map((p, pi) => (
                                    <div key={pi} className="leading-tight">{p.scope || '—'}</div> // react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
                                  ))}
                                </div>
                              );
                            })()}
                          </td>
                          {/* Workshop + CCR/SRT — pairs in stored order (assigned first),
                              line-aligned across both columns */}
                          <td className="hidden max-w-[160px] px-3 py-2.5 lg:table-cell">
                            {(() => {
                              const wsPairs = normalizeWorkshopScopes(j.workshopScopes);
                              if (wsPairs.length === 0) return <span className="text-neutral-600">{s(j.sendToWorkshop) || '—'}</span>;
                              return (
                                <div className="space-y-0.5">
                                  {wsPairs.map((p, pi) => (
                                    <div key={pi} className="truncate leading-tight text-neutral-600" title={p.workshop}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array */}
                                      {p.workshop || '—'}
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="hidden max-w-[160px] px-3 py-2.5 lg:table-cell">
                            {(() => {
                              const wsPairs = normalizeWorkshopScopes(j.workshopScopes);
                              if (wsPairs.length === 0) return <span className="text-neutral-300">—</span>;
                              return (
                                <div className="space-y-0.5">
                                  {wsPairs.map((p, pi) => (
                                    <div key={pi} className="flex items-center gap-1.5 truncate leading-tight" title={p.ccr?.trim() || undefined}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array */}
                                      {p.ccr?.trim() ? (
                                        <>
                                          {/* Dispatch state dot: pulsing gold = in progress; green = visit done. */}
                                          <span
                                            className={`size-1.5 shrink-0 rounded-full ${p.completed ? 'bg-[var(--color-success)]' : 'animate-pulse bg-[var(--color-primary)]'}`}
                                            title={p.completed ? 'Completed by the assigned CCR' : `Assigned to ${p.ccr.trim()} — in progress`}
                                            aria-label={p.completed ? 'Completed by the assigned CCR' : `Assigned to ${p.ccr.trim()} — in progress`}
                                          />
                                          <span className="truncate text-3xs font-extrabold uppercase tracking-label text-charcoal">{p.ccr.trim()}</span>
                                        </>
                                      ) : (
                                        <span className="text-neutral-300">—</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="hidden max-w-[160px] px-3 py-2.5 text-neutral-600 xl:table-cell" title={s(j.address)}>
                            <span className="block truncate">{s(j.address) || <span className="text-neutral-300">—</span>}</span>
                          </td>
                          <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">
                            {s(j.jobTime) || <span className="text-neutral-300">—</span>}
                          </td>
                          {/* Compact: model/location truncate hard so Workshop + Job Scope keep their width */}
                          <td className="hidden max-w-[160px] px-3 py-2.5 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                            {s(j.replacementVehicle) ? (
                              <div className="min-w-0 leading-tight">
                                <span className="flex flex-wrap items-center gap-1">
                                  <span className="whitespace-nowrap font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                  <ChainChip root={s(j.vehicleNumber)} summary={chains.get(s(j.vehicleNumber).toUpperCase())} />
                                </span>
                                {s(j.replacementVehicleModel) && (
                                  <span className="block max-w-[140px] truncate text-xs text-neutral-400" title={s(j.replacementVehicleModel)}>
                                    {s(j.replacementVehicleModel)}
                                  </span>
                                )}
                                {s(j.rplVehLocation) && (
                                  <span className="block max-w-[140px] truncate text-xs text-neutral-500" title={s(j.rplVehLocation)}>{s(j.rplVehLocation)}</span>
                                )}
                                <div className="mt-1">
                                  <RemoveReplacementButton
                                    replacementVehicle={s(j.replacementVehicle)}
                                    sourceVehicleNumber={s(j.vehicleNumber)}
                                  />
                                </div>
                              </div>
                            ) : j.replacementDecision === 'NONE' ? (
                              <div className="flex items-center gap-2">
                                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-500">
                                  No
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleSave(j.id, 'replacementDecision', '')}
                                  className="interactive shrink-0 text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-charcoal hover:underline"
                                  aria-label={`Undo no-replacement decision for ${s(j.vehicleNumber) || 'job'}`}
                                >
                                  undo
                                </button>
                              </div>
                            ) : j.replacementDecision === 'NEEDED' ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setAssignTarget({ vehicle: s(j.vehicleNumber), jobId: j.id })}
                                  disabled={!s(j.vehicleNumber)}
                                  className="interactive inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                                  title="Assign replacement vehicle"
                                  aria-label={`Assign replacement vehicle for ${s(j.vehicleNumber) || 'job'}`}
                                >
                                  <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                  </svg>
                                  Assign
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSave(j.id, 'replacementDecision', '')}
                                  className="interactive shrink-0 text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-charcoal hover:underline"
                                  aria-label={`Undo replacement-needed decision for ${s(j.vehicleNumber) || 'job'}`}
                                >
                                  undo
                                </button>
                              </div>
                            ) : (
                              <span className="inline-flex overflow-hidden rounded-md border border-neutral-200">
                                <button
                                  type="button"
                                  onClick={() => handleSave(j.id, 'replacementDecision', 'NEEDED')}
                                  disabled={!s(j.vehicleNumber)}
                                  className="interactive inline-flex h-6 items-center px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40"
                                  title="Replacement vehicle needed"
                                  aria-label={`Replacement needed for ${s(j.vehicleNumber) || 'job'}`}
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSave(j.id, 'replacementDecision', 'NONE')}
                                  disabled={!s(j.vehicleNumber)}
                                  className="interactive inline-flex h-6 items-center border-l border-neutral-200 px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal"
                                  title="No replacement needed"
                                  aria-label={`No replacement needed for ${s(j.vehicleNumber) || 'job'}`}
                                >
                                  No
                                </button>
                              </span>
                            )}
                          </td>
                          <td className="hidden max-w-[180px] px-3 py-2.5 text-neutral-600 xl:table-cell" title={s(j.remarks)}>
                            <span className="block whitespace-pre-wrap break-words line-clamp-2">
                              {s(j.remarks) || <span className="text-neutral-300">—</span>}
                            </span>
                          </td>
                          <td className="hidden max-w-[180px] px-3 py-2.5 text-neutral-600 xl:table-cell" title={s(j.vehReplRemarks)}>
                            <span className="block whitespace-pre-wrap break-words line-clamp-2">
                              {s(j.vehReplRemarks) || <span className="text-neutral-300">—</span>}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge tone={STATUS_TONE[j.status] ?? 'neutral'} size="sm">
                              {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                            </StatusBadge>
                          </td>
                          <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setEditJob(j)}
                              title="Edit job details"
                              aria-label={`Edit job ${s(j.vehicleNumber) || ''}`}
                              className="interactive inline-flex size-7 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-500 hover:border-charcoal hover:text-charcoal"
                            >
                              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
                              </svg>
                            </button>
                          </td>
                        </tr>

                        {/* ── Expanded detail row ── */}
                        {isExpanded && (
                          <tr>
                            <td colSpan={13} className="p-0" onClick={(e) => e.stopPropagation()}>
                              <JobDetailExpanded
                                job={j}
                                date={date}
                                slotKey={sm.key}
                                slotLabel={sm.label}
                                handleSave={handleSave}
                                setSendTarget={setSendTarget}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {/* Ghost rows — jobs that sat here but were carried forward.
                      Read-only tombstones so the day's history stays truthful. */}
                  {ghosts.map((g) => (
                    <tr key={`ghost-${g.id}`} className="bg-neutral-50/70 text-neutral-400">
                      <td className="px-3 py-2">{s(g.jobPic) || '—'}</td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-1.5 opacity-70">
                          <svg className="size-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 7l5 5-5 5" /></svg>
                          <span className="min-w-0 leading-tight">
                            <span className="block text-sm font-semibold line-through decoration-neutral-300">{s(g.vehicleNumber) || '—'}</span>
                            {s(g.vehicleModel) && <span className="block max-w-[120px] truncate text-xs">{s(g.vehicleModel)}</span>}
                          </span>
                        </span>
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-2 italic">{s(g.company) || '—'}</td>
                      <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2 italic lg:table-cell">{s(g.jobScope) || '—'}</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td className="hidden px-3 py-2 xl:table-cell">—</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td className="hidden px-3 py-2 xl:table-cell">—</td>
                      <td className="hidden px-3 py-2 xl:table-cell">—</td>
                      <td colSpan={2} className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--status-warning-fg)]">
                          Carried forward → {g.movedToDate ?? '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </WideTableScroller>
          )}
        </div>
      )}

      {assignTarget && (
        <AssignReplacementModal
          sourceVehicleNumber={assignTarget.vehicle}
          detailingJobId={assignTarget.jobId}
          defaultReason="SERVICING"
          onClose={() => setAssignTarget(null)}
        />
      )}

      {editJob && (
        <EditJobModal
          job={editJob}
          onClose={() => setEditJob(null)}
          onSaved={invalidateDetailing}
        />
      )}
    </div>
  );
}
