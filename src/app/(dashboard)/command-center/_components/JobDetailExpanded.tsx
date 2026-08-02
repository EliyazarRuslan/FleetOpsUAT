'use client';

import { useState } from 'react';
import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import TimeCell from '@/components/command-center/TimeCell';

import type { DetailingJob, SendTarget } from '../_lib/types';
import { SLOT_META, STATUS_OPTIONS, STATUS_BADGE, s } from '../_lib/constants';
import { normalizeWorkshopScopes, workshopScopesKey } from '../_lib/workshopScopes';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import { RENTAL_STATE_LABEL, rentalStateOf } from '@/lib/rentalState';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';

/** dd MMM HH:mm (SGT) for the Failed History rows. */
function fmtFailedAt(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}
import WorkshopScopeEditor from './WorkshopScopeEditor';
import JobAttachments from './JobAttachments';
import JobJourneyTimeline from './JobJourneyTimeline';
import JobHistoryModal from './JobHistoryModal';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import FieldRow from './FieldRow';

interface JobDetailExpandedProps {
  job: DetailingJob;
  date: string;
  /** Slot key the job currently sits in (drives the reschedule select). */
  slotKey: string;
  /** Human slot label — used in aria labels only. */
  slotLabel: string;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  setConfirmRevoke: (
    s: { job: DetailingJob; timeSlot: string; mode: 'REASSIGN' | 'CANCEL' } | null,
  ) => void;
  onDispatch: (t: { jobId: string; vehicleNumber: string | null }) => void;
}

/**
 * Full-width expanded job detail — Job Details + Vehicle & Notes cards,
 * CCR/SRT Progress and Job Journey. Shared by the slot panels and the
 * Ready To Return Vehicles section so both expand identically.
 */
// react-doctor-disable-next-line react-doctor/no-giant-component -- single cohesive detail panel; splitting would scatter the job-field layout
export default function JobDetailExpanded({
  job: j,
  date,
  slotKey,
  slotLabel,
  handleSave,
  setSendTarget,
  setConfirmRevoke,
  onDispatch,
}: JobDetailExpandedProps) {
  // Collapsed by default — the link feed can run long; expand on demand.
  const [runnerCollapsed, setRunnerCollapsed] = useState(true);
  const [failedHistoryOpen, setFailedHistoryOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showReplHistory, setShowReplHistory] = useState(false);
  // Field-level edit grants for the current user — null = unknown (still
  // loading), don't grey anything; the server enforces regardless.
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  const { canDo } = useModulePermissions('detailing');
  // A replacement-needed job holds every CCR handoff — the assign control, the
  // scope editor's CCR buttons, and Dispatch — until the plate is on the job.
  const assignBlocked = ccrAssignBlockReason(j.replacementDecision, j.replacementVehicle);
  const canDispatch = canDo('dispatch') && !assignBlocked;
  // Reschedule draft — date/slot picks stage locally and only move the job
  // when the CCE presses Reschedule (an onChange move was too easy to fire
  // by accident). Seeded from props; the row remounts per expansion.
  const [draftDate, setDraftDate] = useState(date); // react-doctor-disable-line react-doctor/no-derived-useState -- deliberate draft; applied only via the Reschedule button
  const [draftSlot, setDraftSlot] = useState(slotKey); // react-doctor-disable-line react-doctor/no-derived-useState -- deliberate draft; applied only via the Reschedule button
  const rescheduleDirty = (draftDate !== date && draftDate !== '') || draftSlot !== slotKey;
  const applyReschedule = () => {
    if (draftDate && draftDate !== date) handleSave(j.id, 'jobDate', draftDate);
    if (draftSlot !== slotKey) handleSave(j.id, 'timeSlot', draftSlot);
  };
  /** Cancel the JOB (status → CANCELLED). Any active CCR/SRT link is revoked
   *  too so the runner can't keep acting on a dead job. Reopen Job undoes. */
  const handleCancelJob = () => {
    const hasLink = Boolean(j.activeRunnerCount && j.activeRunnerCount > 0);
    const msg = hasLink
      ? `Cancel job ${s(j.vehicleNumber) || ''}? The active CCR/SRT link will be revoked too.`
      : `Cancel job ${s(j.vehicleNumber) || ''}?`;
    if (!window.confirm(msg)) return;
    handleSave(j.id, 'status', 'CANCELLED');
    if (hasLink) {
      fetch('/api/runner/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: j.id, mode: 'CANCEL' }),
      }).catch((e) => console.error('[cancel job] link revoke failed:', e));
    }
  };
  return (
    <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
      {/* Header strip */}
      <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
        <span className="text-sm font-bold text-charcoal">{s(j.vehicleNumber)}</span>
        <span className="text-xs text-neutral-500">{s(j.vehicleModel)}</span>
        <span className="text-xs text-neutral-400">|</span>
        <span className="text-xs text-neutral-500">{s(j.company)}</span>
        {/* Rental state — only for the merged Open / Close Rental lane. Derived
            from the replacement vehicle, so it follows assign/unassign with no
            second field to keep in step (@/lib/rentalState). */}
        {(() => {
          const rental = rentalStateOf({ timeSlot: slotKey, replacementVehicle: j.replacementVehicle });
          if (!rental) return null;
          const closed = rental === 'CLOSE_RENTAL';
          return (
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-label ${
                closed ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
              }`}
              title={closed
                ? `Close Rental — replacement ${s(j.replacementVehicle)} is on this job`
                : 'Open Rental — assigning a replacement closes the rental'}
            >
              {RENTAL_STATE_LABEL[rental]}
            </span>
          );
        })()}
        {/* CCR/SRT + lifecycle actions — moved up from the progress section
            header so they read as job-level actions. */}
        <div className="flex items-center gap-1.5 pl-2">
          <button
            type="button"
            onClick={() => onDispatch({ jobId: j.id, vehicleNumber: j.vehicleNumber })}
            disabled={!canDispatch}
            className="interactive inline-flex h-6 items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-extrabold uppercase tracking-label text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
            title={canDispatch ? "Dispatch this job to a field officer's mobile app" : (assignBlocked ?? 'Not permitted for your role')}
            aria-label={`Dispatch ${s(j.vehicleNumber) || 'job'} (${slotLabel}) to mobile app`}
          >
            Dispatch
          </button>
          <button
            type="button"
            onClick={() => setConfirmRevoke({ job: j, timeSlot: slotKey, mode: 'REASSIGN' })}
            disabled={!(j.activeRunnerCount && j.activeRunnerCount > 0)}
            className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
            title={j.activeRunnerCount ? 'Revoke active link + assign new CCR/SRT' : 'No active CCR/SRT link'}
            aria-label={`Reassign CCR/SRT for ${s(j.vehicleNumber) || 'job'} (${slotLabel})`}
          >
            Reassign
          </button>
          <button
            type="button"
            onClick={() => handleSave(j.id, 'status', 'READY_RETURN')}
            disabled={j.status === 'COMPLETED' || j.status === 'READY_RETURN'}
            className="interactive inline-flex h-6 items-center rounded-md bg-[var(--color-primary)] px-2 text-[10px] font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40"
            title="Vehicle ready to return — moves to the Ready To Return Vehicles section"
            aria-label={`Return vehicle ${s(j.vehicleNumber) || ''} (${slotLabel})`}
          >
            Return Vehicle
          </button>
          <button
            type="button"
            onClick={() => handleSave(j.id, 'status', 'PENDING')}
            disabled={j.status !== 'COMPLETED' && j.status !== 'CANCELLED' && j.status !== 'READY_RETURN'}
            className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
            title={j.status === 'COMPLETED' || j.status === 'CANCELLED' || j.status === 'READY_RETURN' ? 'Reopen this job — status back to Pending' : 'Only completed, cancelled or ready-to-return jobs can be reopened'}
            aria-label={`Reopen job ${s(j.vehicleNumber) || ''} (${slotLabel})`}
          >
            Reopen Job
          </button>
          <button
            type="button"
            onClick={handleCancelJob}
            disabled={j.status === 'CANCELLED' || j.status === 'COMPLETED'}
            className="interactive inline-flex h-6 items-center rounded-md border border-red-200 bg-red-50 px-2 text-[10px] font-extrabold uppercase tracking-label text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
            title={j.status === 'CANCELLED' ? 'Job already cancelled' : j.status === 'COMPLETED' ? 'Completed jobs cannot be cancelled — use Reopen Job first' : 'Cancel this job'}
            aria-label={`Cancel job ${s(j.vehicleNumber) || ''} (${slotLabel})`}
          >
            Cancel
          </button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* Reschedule: pick date + slot, then press Reschedule to move */}
          <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1">
            <svg className="size-3.5 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
            <input
              type="date"
              aria-label="Move to another date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded w-28"
              title="Pick a date, then press Reschedule"
            />
            <select
              aria-label="Move to another time slot"
              value={draftSlot}
              onChange={(e) => setDraftSlot(e.target.value)}
              className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded"
              title="Pick a slot, then press Reschedule"
            >
              {SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <button
              type="button"
              onClick={applyReschedule}
              disabled={!rescheduleDirty}
              className="interactive ml-1 inline-flex h-6 items-center rounded-md bg-charcoal px-2 text-[10px] font-extrabold uppercase tracking-label text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40"
              title={rescheduleDirty ? 'Move this job to the picked date and slot' : 'Pick a different date or slot first'}
              aria-label={`Reschedule job ${s(j.vehicleNumber) || ''} to the picked date and slot`}
            >
              Reschedule
            </button>
          </div>
          {/* Status */}
          <select
            aria-label={`Status for ${s(j.vehicleNumber) || 'job'}`}
            value={j.status}
            onChange={(e) => handleSave(j.id, 'status', e.target.value)}
            className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${STATUS_BADGE[j.status] ?? ''}`}
          >
            {/* Statuses outside the standard cycle (e.g. READY_RETURN) still
                need a visible option, else the select misreports the value. */}
            {!STATUS_OPTIONS.some((o) => o.value === j.status) && (
              <option value={j.status}>{j.status.replace(/_/g, ' ')}</option>
            )}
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
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-charcoal">Job Details</h4>
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              title="Job history — comments, status updates and actions"
              aria-label={`View history for ${s(j.vehicleNumber) || 'job'}`}
              className="interactive inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-extrabold uppercase tracking-label text-neutral-600 hover:border-charcoal hover:text-charcoal"
            >
              <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              History
            </button>
          </div>
          <div className="px-4 py-3 grid grid-cols-2 gap-3">
            {/* Job PIC — the person who created the job. Seeded from the
                creator (or the vehicle's Fleet CCE) and editable here: the
                slot row shows it read-only, so this is its only edit surface. */}
            <FieldRow label="Job PIC"><EditCell value={s(j.jobPic)} jobId={j.id} field="jobPic" variant="box" disabled={!canEdit('jobPic')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Job Type"><EditCell value={s(j.jobType)} jobId={j.id} field="jobType" variant="box" disabled={!canEdit('jobType')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Pitstop Order ID"><EditCell value={s(j.pitstopOrderId)} jobId={j.id} field="pitstopOrderId" variant="box" disabled={!canEdit('pitstopOrderId')} onSave={handleSave} /></FieldRow>
            {/* Company lives here rather than on the row — slot rows are
                read-only, so the expanded panel is the only inline surface. */}
            <FieldRow label="Company"><EditCell value={s(j.company)} jobId={j.id} field="company" variant="box" disabled={!canEdit('company')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Customer Name"><EditCell value={s(j.username)} jobId={j.id} field="username" variant="box" disabled={!canEdit('username')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Customer Contact"><EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" variant="box" disabled={!canEdit('contactNumber')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Vehicle Model"><EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" variant="box" disabled={!canEdit('vehicleModel')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Job Time"><TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" variant="box" disabled={!canEdit('jobTime')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Attended By">
              <span className="text-xs text-neutral-700">
                {s(j.attendedBy) || <span className="text-neutral-300">-</span>}
              </span>
            </FieldRow>
            <div className="col-span-2">
              <FieldRow label="Address"><EditCell value={s(j.address)} jobId={j.id} field="address" variant="box" disabled={!canEdit('address')} onSave={handleSave} /></FieldRow>
            </div>
            <div className="col-span-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Workshop & Job Scope</span>
              <div className="mt-1.5">
                <WorkshopScopeEditor
                  key={`big-${j.id}-${workshopScopesKey(j.workshopScopes)}`}
                  jobId={j.id}
                  pairs={j.workshopScopes ?? []}
                  legacyWorkshop={s(j.sendToWorkshop)}
                  legacyScope={s(j.jobScope)}
                  onSave={handleSave}
                  canEditScopes={canEdit('workshopScopes')}
                  onSendJob={(pair, idx) => setSendTarget({ job: j, timeSlot: slotKey, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — '), pairIndex: idx, currentCcr: pair.ccr })}
                  onReadyToReturn={() => handleSave(j.id, 'status', 'READY_RETURN')}
                  assignBlockedReason={assignBlocked}
                />
              </div>
            </div>
            {/* Failed History — every FAILED tick ever recorded on this job's
                workshop visits (append-only; unticking FAILED never erases it).
                Each tick freed the live CCR for reassignment; the who/when
                lands here, newest first. */}
            {(() => {
              const failures = normalizeWorkshopScopes(j.workshopScopes)
                .flatMap((p) => (p.failures ?? []).map((f) => ({ workshop: p.workshop, scope: p.scope, ccr: f.ccr, at: f.at, reason: f.reason })))
                .sort((a, b) => b.at.localeCompare(a.at));
              if (failures.length === 0) return null;
              return (
                <div className="col-span-2">
                  <button
                    type="button"
                    onClick={() => setFailedHistoryOpen((o) => !o)}
                    aria-expanded={failedHistoryOpen}
                    aria-controls={`failed-history-${j.id}`}
                    className="interactive flex items-center gap-1.5 rounded text-xs font-semibold uppercase tracking-wider text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
                  >
                    <svg className={`size-3 shrink-0 transition-transform ${failedHistoryOpen ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                    Failed History
                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">{failures.length}</span>
                  </button>
                  {failedHistoryOpen && (
                  <div id={`failed-history-${j.id}`} className="mt-1.5 divide-y divide-red-100 rounded-lg border border-red-200 bg-red-50/50">
                    {failures.map((f) => (
                      <div key={`${f.workshop}-${f.scope}-${f.at}`} className="px-3 py-1.5 text-xs">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          <span className="font-semibold text-charcoal">{f.workshop || '—'}</span>
                          <span className="min-w-0 flex-1 truncate text-neutral-600" title={f.scope}>{f.scope || '—'}</span>
                          <span className="text-[10px] font-extrabold uppercase tracking-label text-red-700">
                            {f.ccr || 'Unassigned'}
                          </span>
                          <span className="tabular-nums text-neutral-500">{fmtFailedAt(f.at)}</span>
                        </div>
                        {f.reason && (
                          <p className="mt-0.5 text-[11px] italic text-red-800/80">“{f.reason}”</p>
                        )}
                      </div>
                    ))}
                  </div>
                  )}
                </div>
              );
            })()}
            <FieldRow label="Return By"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" variant="box" disabled={!canEdit('retBy')} onSave={handleSave} /></FieldRow>
          </div>
        </div>

        {/* Right: Vehicle & Notes */}
        <div className="rounded-lg border border-neutral-200 overflow-hidden lg:col-span-2">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-charcoal">Vehicle & Notes</h4>
            <button
              type="button"
              onClick={() => setShowReplHistory(true)}
              title="Replacement history — every unit that ever covered this vehicle, with assign/release dates"
              aria-label={`View replacement history for ${s(j.vehicleNumber) || 'job'}`}
              className="interactive inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-extrabold uppercase tracking-label text-neutral-600 hover:border-charcoal hover:text-charcoal"
            >
              <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              Repl. History
            </button>
          </div>
          <div className="px-4 py-3 grid grid-cols-2 gap-3">
            <FieldRow label="Replacement Vehicle">
              {/* No plate yet — surface the Yes/No decision so a job waiting
                  for a replacement doesn't read as "-". */}
              {s(j.replacementVehicle) ? (
                <span className="text-xs text-neutral-700">{s(j.replacementVehicle)}</span>
              ) : j.replacementDecision === 'NEEDED' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-label text-amber-800">
                  <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                  Yes — needed
                </span>
              ) : j.replacementDecision === 'NONE' ? (
                <span className="text-xs text-neutral-500">No — not needed</span>
              ) : (
                <span className="text-xs text-neutral-300">-</span>
              )}
            </FieldRow>
            <FieldRow label="Repl. Model">
              <span className="text-xs text-neutral-700">
                {s(j.replacementVehicleModel) || <span className="text-neutral-300">-</span>}
              </span>
            </FieldRow>
            <FieldRow label="Back to Back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" variant="box" disabled={!canEdit('backToBack')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Repl. Location"><span className="text-xs text-neutral-700">{s(j.rplVehLocation) || <span className="text-neutral-300">-</span>}</span></FieldRow>
            <FieldRow label="User Email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" variant="box" disabled={!canEdit('userEmail')} onSave={handleSave} /></FieldRow>
            <FieldRow label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" variant="box" disabled={!canEdit('detailId')} onSave={handleSave} /></FieldRow>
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
              <div className="mt-0.5"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" variant="box" disabled={!canEdit('remarks')} onSave={handleSave} /></div>
            </div>
            <div className="col-span-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Veh Repl Remarks</span>
              <div className="mt-0.5"><EditArea value={s(j.vehReplRemarks)} jobId={j.id} field="vehReplRemarks" variant="box" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} /></div>
            </div>
            <div className="col-span-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                {(j.photoUrls ?? []).length > 0 ? `Attachment · ${(j.photoUrls ?? []).length}` : 'Attachment'}
              </span>
              <div className="mt-0.5">
                <JobAttachments jobId={j.id} urls={j.photoUrls ?? []} workshopScopes={j.workshopScopes} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Runner progress — manager-side view of handoff status */}
      <div className="mt-4 rounded-lg border border-neutral-200 overflow-hidden">
        <div className={`bg-neutral-50 px-4 py-2 flex items-center justify-between gap-2 ${runnerCollapsed ? '' : 'border-b border-neutral-200'}`}>
          <button
            type="button"
            onClick={() => setRunnerCollapsed((c) => !c)}
            aria-expanded={!runnerCollapsed}
            aria-controls={`runner-progress-${j.id}`}
            className="interactive flex min-w-0 items-baseline gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
          >
            <svg className={`size-3 shrink-0 self-center text-neutral-400 transition-transform ${runnerCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
            <h4 className="text-xs font-semibold text-charcoal">CCR/SRT Progress</h4>
            {j.latestJobRef && (
              <span className="font-mono text-[11px] font-semibold tracking-wider text-neutral-500 truncate">
                · {j.latestJobRef}
              </span>
            )}
          </button>
        </div>
        {!runnerCollapsed && (
          <div id={`runner-progress-${j.id}`} className="px-4 py-3">
            <ScopeProgress jobId={j.id} workshopScopes={j.workshopScopes ?? []} />
          </div>
        )}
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

      {showHistory && (
        <JobHistoryModal jobId={j.id} vehicleNumber={s(j.vehicleNumber)} onClose={() => setShowHistory(false)} />
      )}

      {/* Replacement chain history for this vehicle — fc_replacement_events
          keeps every hop, so cleared/released covers stay visible here. */}
      {showReplHistory && (
        <ReplacementHistoryModal isOpen onClose={() => setShowReplHistory(false)} initialQuery={s(j.vehicleNumber)} />
      )}
    </div>
  );
}
