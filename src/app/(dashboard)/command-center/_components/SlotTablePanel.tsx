'use client';

import { Fragment, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import CapacityBar from '@/components/command-center/CapacityBar';
import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import RunnerTimeline from '@/components/command-center/RunnerTimeline';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import { jobMatchesNeedsYou, type NeedsYouCategory } from '@/components/command-center/needsYou';

import type { DetailingJob, GhostJob } from '../_lib/types';
import {
  SLOT_META,
  STATUS_OPTIONS,
  STATUS_LABEL,
  STATUS_BADGE,
  STATUS_TONE,
  TASK_ROW,
  TASK_BADGE,
  s,
} from '../_lib/constants';
import TimeCell from '@/components/command-center/TimeCell';
import WorkshopScopeEditor from './WorkshopScopeEditor';
import JobJourneyTimeline from './JobJourneyTimeline';
import PicCell from './PicCell';
import FieldRow from './FieldRow';
import NewJobForm from './NewJobForm';
import AssignReplacementModal from './AssignReplacementModal';
import EditJobModal from './EditJobModal';
import RemoveReplacementButton from './RemoveReplacementButton';
import DispatchToMobileModal from '@/components/recoveries/DispatchToMobileModal';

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
  setSendTarget: (t: { job: DetailingJob; timeSlot: string; scope?: string } | null) => void;
  setConfirmRevoke: (
    s: { job: DetailingJob; timeSlot: string; mode: 'REASSIGN' | 'CANCEL' } | null,
  ) => void;
  invalidateDetailing: () => void;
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
  setConfirmRevoke,
  invalidateDetailing,
}: SlotTablePanelProps) {
  const sm = slot;
  const getFresh = useFreshRegistry();
  const [assignTarget, setAssignTarget] = useState<string | null>(null);
  const [editJob, setEditJob] = useState<DetailingJob | null>(null);
  const [dispatchTarget, setDispatchTarget] = useState<{
    jobId: string;
    vehicleNumber: string | null;
  } | null>(null);

  return (
    <div>
      {/* Section header — dark bg, white text, collapsible */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-controls={`slot-panel-${sm.key}`}
        className={`flex w-full items-center justify-between gap-3 rounded-t-md bg-[var(--color-band-bg)] px-4 py-2.5 text-[var(--color-band-fg)] border border-neutral-200 border-b-[3px] border-b-[var(--color-gb-gold)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <span className="font-mono text-xs font-bold uppercase tracking-eyebrow text-[var(--color-gb-gold)]">
            {String(slotIndex + 1).padStart(2, '0')}
          </span>
          <h2 className="font-display text-sm font-semibold tracking-tight">{sm.label}</h2>
        </div>
        <CapacityBar count={jobs.length} max={sm.maxSlots} />
      </button>

      {!collapsed && (
        <div id={`slot-panel-${sm.key}`}>
          {!detail && isLoading ? (
            <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-3 space-y-2">
              <div className="skeleton h-4 w-3/4" />
              <div className="skeleton h-4 w-1/2" />
            </div>
          ) : !detail && isError ? (
            <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white p-4 text-center text-sm text-neutral-500">
              <span className="text-red-600">Failed to load</span>
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                className="ml-2 font-semibold text-charcoal underline underline-offset-2 hover:text-neutral-700 disabled:opacity-60"
              >
                {isFetching ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ) : jobs.length === 0 && ghosts.length === 0 && addingSlot !== sm.key ? (
            <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-6 text-center text-sm italic text-neutral-400">
              No jobs in this slot. Click + to add
              <button type="button" onClick={() => setAddingSlot(sm.key)} className="ml-2 not-italic text-charcoal font-semibold hover:underline">+ Add</button>
            </div>
          ) : (
            <div className="border border-t-0 border-neutral-200 rounded-b-xl overflow-x-auto bg-white">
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
                {jobs.map((j) => {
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
                                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${TASK_BADGE[s(j.taskStatus)] ?? 'bg-neutral-100 text-neutral-500'}`}>
                                  {s(j.taskStatus) === 'DONE' ? 'Done' : 'To Do'}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-neutral-500 mt-0.5 truncate">
                              {s(j.company) || '—'}
                              {s(j.jobPic) && <span className="text-neutral-400"> · PIC {s(j.jobPic)}</span>}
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
                            {s(j.pickUpBy) && (
                              <span className="inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                                Pickup: {s(j.pickUpBy)}
                              </span>
                            )}
                            {s(j.replacementVehicle) && (
                              <span className="inline-block rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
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
                                className={`h-9 w-full rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${STATUS_BADGE[j.status] ?? ''}`}
                              >
                                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            </FieldRow>
                            <FieldRow label="Replacement">
                              {s(j.replacementVehicle) ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="text-xs font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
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
                                    onClick={() => setAssignTarget(s(j.vehicleNumber))}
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
                                  key={`${j.id}-${(j.workshopScopes ?? []).length}`}
                                  jobId={j.id}
                                  pairs={j.workshopScopes ?? []}
                                  legacyWorkshop={s(j.sendToWorkshop)}
                                  legacyScope={s(j.jobScope)}
                                  onSave={handleSave}
                                  onSendJob={(pair) => setSendTarget({ job: j, timeSlot: sm.key, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — ') })}
                                  onReadyToReturn={() => handleSave(j.id, 'status', 'READY_RETURN')}
                                />
                              </FieldRow>
                            </div>
                            <FieldRow label="Vehicle Model">
                              <EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Job Time">
                              <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Return By">
                              <EditCell value={s(j.retBy)} jobId={j.id} field="retBy" onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Back to Back">
                              <EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Attended By">
                              <span className="text-xs text-neutral-700">
                                {s(j.attendedBy) || <span className="text-neutral-300">-</span>}
                              </span>
                            </FieldRow>
                            <FieldRow label="Customer Name">
                              <EditCell value={s(j.username)} jobId={j.id} field="username" onSave={handleSave} />
                            </FieldRow>
                            <FieldRow label="Customer Contact">
                              <EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" onSave={handleSave} />
                            </FieldRow>
                            <div className="col-span-2">
                              <FieldRow label="Address">
                                <EditCell value={s(j.address)} jobId={j.id} field="address" onSave={handleSave} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label="Remarks">
                                <EditArea value={s(j.remarks)} jobId={j.id} field="remarks" onSave={handleSave} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label={(j.photoUrls ?? []).length > 0 ? `Attachment · ${(j.photoUrls ?? []).length}` : 'Attachment'}>
                                <AttachmentGrid urls={j.photoUrls ?? []} />
                              </FieldRow>
                            </div>
                            <div className="col-span-2">
                              <FieldRow label="CCR/SRT Progress">
                                <RunnerTimeline jobId={j.id} />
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
              <table className="hidden md:table w-full text-xs">
                <thead>
                  <tr className="bg-neutral-50/80">
                    <th className="label-th w-32 p-3 text-left">Vehicle</th>
                    <th className="label-th p-3 text-left">Company</th>
                    <th className="label-th hidden p-3 text-left xl:table-cell">Customer</th>
                    <th className="label-th hidden p-3 text-left lg:table-cell">Job Scope</th>
                    <th className="label-th hidden p-3 text-left xl:table-cell">Address</th>
                    <th className="label-th hidden w-20 p-3 text-left lg:table-cell">Job Time</th>
                    <th className="label-th p-3 text-left">CCE</th>
                    <th className="label-th hidden p-3 text-left lg:table-cell">Repl. Vehicle</th>
                    <th className="label-th w-24 p-3 text-left">Status</th>
                    <th className="label-th w-8 p-3 text-right">
                      <button type="button" onClick={() => setAddingSlot(addingSlot === sm.key ? null : sm.key)} className="rounded bg-charcoal px-1.5 py-0.5 text-xs font-bold text-white hover:bg-neutral-700" title="Add job" aria-label={`Add job to ${sm.label}`}>+</button>
                    </th>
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
                  {jobs.map((j) => {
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
                                    className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label ${
                                      (j.carriedCount ?? 0) >= 2 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                                    }`}
                                    title={`Not taken since ${j.carriedFromDate ?? 'its original day'} — carried forward ${j.carriedCount} time${(j.carriedCount ?? 0) > 1 ? 's' : ''}`}
                                  >
                                    Carried · Day {(j.carriedCount ?? 0) + 1}
                                  </span>
                                )}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-[180px] px-3 py-2.5 text-neutral-600" title={s(j.company)} onClick={(e) => e.stopPropagation()}>
                            <EditCell value={s(j.company)} jobId={j.id} field="company" onSave={handleSave} />
                          </td>
                          <td className="hidden max-w-[140px] px-3 py-2.5 text-neutral-600 xl:table-cell" title={s(j.username)} onClick={(e) => e.stopPropagation()}>
                            <EditCell value={s(j.username)} jobId={j.id} field="username" onSave={handleSave} />
                          </td>
                          <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2.5 text-sm leading-snug text-neutral-600 lg:table-cell">{s(j.jobScope) || '—'}</td>
                          <td className="hidden max-w-[160px] px-3 py-2.5 text-neutral-600 xl:table-cell" title={s(j.address)} onClick={(e) => e.stopPropagation()}>
                            <EditCell value={s(j.address)} jobId={j.id} field="address" onSave={handleSave} />
                          </td>
                          <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                            <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" onSave={handleSave} />
                          </td>
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <PicCell value={s(j.jobPic)} />
                          </td>
                          <td className="hidden px-3 py-2.5 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                            {s(j.replacementVehicle) ? (
                              <div className="flex items-start gap-2">
                                <div className="min-w-0 flex-1 leading-tight">
                                  <span className="font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                  {s(j.replacementVehicleModel) && (
                                    <span className="block max-w-[180px] truncate text-xs text-neutral-400" title={s(j.replacementVehicleModel)}>
                                      {s(j.replacementVehicleModel)}
                                    </span>
                                  )}
                                  {s(j.rplVehLocation) && (
                                    <span className="block text-xs text-neutral-500">{s(j.rplVehLocation)}</span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center self-center">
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
                                  onClick={() => setAssignTarget(s(j.vehicleNumber))}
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
                            <td colSpan={10} className="p-0" onClick={(e) => e.stopPropagation()}>
                              <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                                {/* Header strip */}
                                <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
                                  <span className="text-sm font-bold text-charcoal">{s(j.vehicleNumber)}</span>
                                  <span className="text-xs text-neutral-500">{s(j.vehicleModel)}</span>
                                  <span className="text-xs text-neutral-400">|</span>
                                  <span className="text-xs text-neutral-500">{s(j.company)}</span>
                                  <div className="ml-auto flex items-center gap-2">
                                    {/* Reschedule: date + slot */}
                                    <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1">
                                      <svg className="size-3.5 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
                                      <input
                                        type="date"
                                        aria-label="Move to another date"
                                        defaultValue={date}
                                        onChange={(e) => { if (e.target.value && e.target.value !== date) handleSave(j.id, 'jobDate', e.target.value); }}
                                        className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded w-28"
                                        title="Move to another date"
                                      />
                                      <select
                                        aria-label="Move to another time slot"
                                        defaultValue={sm.key}
                                        onChange={(e) => { if (e.target.value !== sm.key) handleSave(j.id, 'timeSlot', e.target.value); }}
                                        className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded"
                                        title="Move to another time slot"
                                      >
                                        {SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                                      </select>
                                    </div>
                                    {/* Status */}
                                    <select
                                      aria-label={`Status for ${s(j.vehicleNumber) || 'job'}`}
                                      value={j.status}
                                      onChange={(e) => handleSave(j.id, 'status', e.target.value)}
                                      className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${STATUS_BADGE[j.status] ?? ''}`}
                                    >
                                      {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                    </select>
                                  </div>
                                </div>

                                {/* Two-column card layout */}
                                {/* Left card wider (3/5) so the Workshop rows fit Assign to CCR +
                                    Ready to Return; Vehicle & Notes narrows to 2/5. */}
                                <div className="grid gap-4 lg:grid-cols-5">
                                  {/* Left: Job Details */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden lg:col-span-3">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-semibold text-charcoal">Job Details</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                      <FieldRow label="Job Type"><EditCell value={s(j.jobType)} jobId={j.id} field="jobType" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Pitstop Order ID"><EditCell value={s(j.pitstopOrderId)} jobId={j.id} field="pitstopOrderId" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Customer Name"><EditCell value={s(j.username)} jobId={j.id} field="username" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Customer Contact"><EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Vehicle Model"><EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Job Time"><TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Attended By">
                                        <span className="text-xs text-neutral-700">
                                          {s(j.attendedBy) || <span className="text-neutral-300">-</span>}
                                        </span>
                                      </FieldRow>
                                      <div className="col-span-2">
                                        <FieldRow label="Address"><EditCell value={s(j.address)} jobId={j.id} field="address" onSave={handleSave} /></FieldRow>
                                      </div>
                                      <div className="col-span-2">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Workshop & Job Scope</span>
                                        <div className="mt-1.5">
                                          <WorkshopScopeEditor
                                            key={`big-${j.id}-${(j.workshopScopes ?? []).length}`}
                                            jobId={j.id}
                                            pairs={j.workshopScopes ?? []}
                                            legacyWorkshop={s(j.sendToWorkshop)}
                                            legacyScope={s(j.jobScope)}
                                            onSave={handleSave}
                                            onSendJob={(pair) => setSendTarget({ job: j, timeSlot: sm.key, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — ') })}
                                  onReadyToReturn={() => handleSave(j.id, 'status', 'READY_RETURN')}
                                          />
                                        </div>
                                      </div>
                                      <FieldRow label="Return By"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" onSave={handleSave} /></FieldRow>
                                    </div>
                                  </div>

                                  {/* Right: Vehicle & Notes */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden lg:col-span-2">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-semibold text-charcoal">Vehicle & Notes</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                      <FieldRow label="Replacement Vehicle">
                                        <span className="text-xs text-neutral-700">
                                          {s(j.replacementVehicle) || <span className="text-neutral-300">-</span>}
                                        </span>
                                      </FieldRow>
                                      <FieldRow label="Repl. Model">
                                        <span className="text-xs text-neutral-700">
                                          {s(j.replacementVehicleModel) || <span className="text-neutral-300">-</span>}
                                        </span>
                                      </FieldRow>
                                      <FieldRow label="Back to Back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Repl. Location"><span className="text-xs text-neutral-700">{s(j.rplVehLocation) || <span className="text-neutral-300">-</span>}</span></FieldRow>
                                      <FieldRow label="User Email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" onSave={handleSave} /></FieldRow>
                                      <FieldRow label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" onSave={handleSave} /></FieldRow>
                                      <div className="col-span-2">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Detail Link</span>
                                        <div className="mt-0.5">
                                          {/^https?:\/\//i.test(s(j.detailLink)) ? (
                                            <a href={s(j.detailLink)} target="_blank" rel="noopener noreferrer" className="text-xs text-sky-600 underline hover:text-sky-800 break-all">{s(j.detailLink)}</a>
                                          ) : s(j.detailLink) ? (
                                            <span className="text-xs text-neutral-700 break-all">{s(j.detailLink)}</span>
                                          ) : (
                                            <span className="text-xs text-neutral-300">-</span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="col-span-2">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Remarks</span>
                                        <div className="mt-0.5"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" onSave={handleSave} /></div>
                                      </div>
                                      <div className="col-span-2">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                                          {(j.photoUrls ?? []).length > 0 ? `Attachment · ${(j.photoUrls ?? []).length}` : 'Attachment'}
                                        </span>
                                        <div className="mt-0.5"><AttachmentGrid urls={j.photoUrls ?? []} /></div>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {/* Runner progress — manager-side view of handoff status */}
                                <div className="mt-4 rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
                                    <div className="flex items-baseline gap-2 min-w-0">
                                      <h4 className="text-xs font-semibold text-charcoal">CCR/SRT Progress</h4>
                                      {j.latestJobRef && (
                                        <span className="font-mono text-[11px] font-semibold tracking-wider text-neutral-500 truncate">
                                          · {j.latestJobRef}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRevoke({ job: j, timeSlot: sm.key, mode: 'REASSIGN' })}
                                        disabled={!(j.activeRunnerCount && j.activeRunnerCount > 0)}
                                        className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                                        title={j.activeRunnerCount ? 'Revoke active link + assign new CCR/SRT' : 'No active CCR/SRT link'}
                                        aria-label={`Reassign CCR/SRT for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                      >
                                        Reassign
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRevoke({ job: j, timeSlot: sm.key, mode: 'CANCEL' })}
                                        disabled={!(j.activeRunnerCount && j.activeRunnerCount > 0)}
                                        className="interactive inline-flex h-6 items-center rounded-md border border-red-200 bg-red-50 px-2 text-[10px] font-extrabold uppercase tracking-label text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                                        title={j.activeRunnerCount ? 'Revoke link + clear CCR/SRT assignment' : 'No active CCR/SRT link'}
                                        aria-label={`Cancel CCR/SRT assignment for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDispatchTarget({ jobId: j.id, vehicleNumber: j.vehicleNumber })}
                                        className="interactive inline-flex h-6 items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-extrabold uppercase tracking-label text-emerald-700 hover:bg-emerald-100"
                                        title="Dispatch this job to a field officer's mobile app"
                                        aria-label={`Dispatch ${s(j.vehicleNumber) || 'job'} (${sm.label}) to mobile app`}
                                      >
                                        Dispatch
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSave(j.id, 'status', 'PENDING')}
                                        disabled={j.status !== 'COMPLETED' && j.status !== 'CANCELLED'}
                                        className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                                        title={j.status === 'COMPLETED' || j.status === 'CANCELLED' ? 'Reopen this job — status back to Pending' : 'Only completed or cancelled jobs can be reopened'}
                                        aria-label={`Reopen job ${s(j.vehicleNumber) || ''} (${sm.label})`}
                                      >
                                        Reopen Job
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSave(j.id, 'status', 'READY_RETURN')}
                                        disabled={j.status === 'COMPLETED'}
                                        className="interactive inline-flex h-6 items-center rounded-md bg-[var(--color-primary)] px-2 text-[10px] font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40"
                                        title="Vehicle ready to return — moves to the Ready To Return Vehicles section"
                                        aria-label={`Return vehicle ${s(j.vehicleNumber) || ''} (${sm.label})`}
                                      >
                                        Return Vehicle
                                      </button>
                                    </div>
                                  </div>
                                  <div className="px-4 py-3">
                                    <RunnerTimeline jobId={j.id} />
                                  </div>
                                </div>

                                {/* Job Journey — full movement history: created,
                                    carried-forward hops, reschedules, return. */}
                                <div className="mt-4 rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                    <h4 className="text-xs font-semibold text-charcoal">Job Journey</h4>
                                  </div>
                                  <div className="px-4 py-3">
                                    <JobJourneyTimeline jobId={j.id} />
                                  </div>
                                </div>
                              </div>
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
                      <td className="hidden px-3 py-2 xl:table-cell">—</td>
                      <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2 italic lg:table-cell">{s(g.jobScope) || '—'}</td>
                      <td className="hidden px-3 py-2 xl:table-cell">—</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td className="px-3 py-2">{s(g.jobPic) || '—'}</td>
                      <td className="hidden px-3 py-2 lg:table-cell">—</td>
                      <td colSpan={2} className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-label text-amber-700">
                          Carried forward → {g.movedToDate ?? '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {assignTarget && (
        <AssignReplacementModal
          sourceVehicleNumber={assignTarget}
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

      {dispatchTarget && (
        <DispatchToMobileModal
          caseId={dispatchTarget.jobId}
          dispatchPath={`/api/detailing/${dispatchTarget.jobId}/dispatch`}
          vehicleNumber={dispatchTarget.vehicleNumber}
          title="Dispatch Detailing Job"
          invalidateKeys={[['command-center'], ['detailing']]}
          onClose={() => setDispatchTarget(null)}
        />
      )}
    </div>
  );
}
