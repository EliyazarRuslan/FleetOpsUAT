'use client';

import { useState } from 'react';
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
import { photoCaptionMap, withChecklistCaptions, workshopScopesKey } from '../_lib/workshopScopes';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import { sortJobs, type SortColumn, type SortState } from '../_lib/sortJobs';
import SlotDesktopTable, { type SlotTableViews } from './slotTable/SlotDesktopTable';
import SlotCapacityControl from './SlotCapacityControl';
import SlotPanelFallback from './SlotPanelFallback';
import { slotPanelState } from '../_lib/slotPanelState';
import TimeCell from '@/components/command-center/TimeCell';
import WorkshopScopeEditor from './WorkshopScopeEditor';
import JobDetailExpanded from './JobDetailExpanded';
import WideTableScroller from './WideTableScroller';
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
  /** This panel's own sort (client-side; independent of other panels). */
  sort: SortState | null;
  onSort: (column: SortColumn) => void;
  /** Page-level columns, order and widths shared by every panel. */
  tableViews: SlotTableViews;
}

/** Stable default so an omitted `ghosts` prop keeps referential identity across renders. */
const NO_GHOSTS: GhostJob[] = [];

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
  ghosts = NO_GHOSTS,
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
  sort,
  onSort,
  tableViews,
}: SlotTablePanelProps) {
  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  const sm = slot;
  const getFresh = useFreshRegistry();
  const [assignTarget, setAssignTarget] = useState<{ vehicle: string; jobId: string } | null>(null);
  const [editJob, setEditJob] = useState<DetailingJob | null>(null);
  // `sort` is this panel's own (page-owned so a saved view can seed it);
  // null = the board's own slot_order.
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
      {/* Quiet section header, collapsible. The capacity
          control sits beside the collapse button, not inside it. */}
      <div
        className={`planner-slot-heading flex w-full flex-wrap items-center justify-between gap-3 rounded-t-lg bg-surface-raised px-4 py-3 text-ink border border-warm-border sm:flex-nowrap ${collapsed ? 'rounded-b-lg' : ''}`}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-controls={`slot-panel-${sm.key}`}
          className="interactive flex min-h-11 min-w-0 flex-1 basis-full items-center gap-3 text-left sm:min-h-9 sm:basis-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/60"
        >
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <span className="text-xs font-medium tabular-nums text-neutral-500">
            {String(slotIndex + 1).padStart(2, '0')}
          </span>
          <h2 className="font-display text-sm font-semibold tracking-tight">{sm.label}</h2>
        </button>
        {headerAction}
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
              className="planner-slot-body border border-t-0 border-warm-border rounded-b-lg bg-surface-raised"
              label={`${sm.label} jobs`}
            >
              {/* ── Mobile card view ── */}
              <div className="md:hidden divide-y divide-neutral-100">
                {/* Mobile add job button */}
                <div className="px-4 py-2 bg-neutral-50/60 flex justify-end">
                  <button
                    type="button"
                    onClick={() => { setCreateModalSlot(sm.key); setShowCreateModal(true); }}
                    className="flex items-center gap-1.5 rounded-lg bg-inverse px-3 py-1.5 text-xs font-semibold text-on-inverse hover:bg-inverse-hover transition-colors"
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
                          needsYouFilter && isMatch ? 'bg-[var(--status-danger-bg)]/40' : ''
                        } ${TASK_ROW[s(j.taskStatus)] ?? 'hover:bg-neutral-50/50'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-ink text-sm">{s(j.vehicleNumber) || '—'}</p>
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
                                className={`h-9 w-full rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-ink focus:outline-none ${statusTintClass(j.status)}`}
                              >
                                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            </FieldRow>
                            <FieldRow label="Replacement">
                              {s(j.replacementVehicle) ? (
                                <span className="inline-flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-ink">{s(j.replacementVehicle)}</span>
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
                                    className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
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
                                    className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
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
                                    className="interactive inline-flex h-6 items-center border-l border-neutral-200 px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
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
              <SlotDesktopTable
                rows={rows}
                ghosts={ghosts}
                tableViews={tableViews}
                sort={sort}
                onSort={onSort}
                newJobRow={(colSpan) => addingSlot === sm.key && (
                  <NewJobForm
                    date={date}
                    timeSlot={sm.key}
                    currentCount={jobs.length}
                    maxSlots={sm.maxSlots}
                    colSpan={colSpan}
                    onClose={() => setAddingSlot(null)}
                    onCreated={invalidateDetailing}
                  />
                )}
                rowClassName={(j, isExpanded) => {
                  const isMatch = !needsYouFilter || jobMatchesNeedsYou(j, sm.key, needsYouFilter);
                  const freshCls = glowClass(getFresh('detailing', j.id));
                  return `cursor-pointer transition-colors ${freshCls} ${
                    needsYouFilter && !isMatch ? 'opacity-30' : ''
                  } ${
                    needsYouFilter && isMatch ? 'bg-[var(--status-danger-bg)]/40' : ''
                  } ${TASK_ROW[s(j.taskStatus)] ?? (isExpanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-neutral-50/50')}`;
                }}
                expandedId={expandedId}
                setExpandedId={setExpandedId}
                cellContext={(isExpanded) => ({ isExpanded, chains, handleSave, onAssign: setAssignTarget, onEdit: setEditJob })}
                detail={(j) => (
                  <JobDetailExpanded
                    job={j}
                    date={date}
                    slotKey={sm.key}
                    slotLabel={sm.label}
                    handleSave={handleSave}
                    setSendTarget={setSendTarget}
                  />
                )}
              />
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
