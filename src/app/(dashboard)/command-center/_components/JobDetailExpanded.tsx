'use client';

import { useState } from 'react';
import type { DetailingJob, SendTarget } from '../_lib/types';
import { s } from '../_lib/constants';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import { useEditableFields } from '@/hooks/useEditableFields';
import ClaimAllowanceCard from './ClaimAllowanceCard';
import JobJourneyTimeline from './JobJourneyTimeline';
import JobHistoryModal from './JobHistoryModal';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import JobDetailHeader from './job-detail/JobDetailHeader';
import JobDetailsCard from './job-detail/JobDetailsCard';
import VehicleNotesCard from './job-detail/VehicleNotesCard';
import RunnerProgressSection from './job-detail/RunnerProgressSection';

interface JobDetailExpandedProps {
  job: DetailingJob;
  date: string;
  /** Slot key the job currently sits in (drives the reschedule select). */
  slotKey: string;
  /** Human slot label — used in aria labels only. */
  slotLabel: string;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

/**
 * Full-width expanded job detail — Job Details + Vehicle & Notes cards,
 * CCR/SRT Progress and Job Journey. Shared by the slot panels and the
 * Ready To Return Vehicles section so both expand identically.
 */
export default function JobDetailExpanded({
  job: j,
  date,
  slotKey,
  slotLabel,
  handleSave,
  setSendTarget,
}: JobDetailExpandedProps) {
  const [showHistory, setShowHistory] = useState(false);
  const [showReplHistory, setShowReplHistory] = useState(false);
  // Field-level edit grants for the current user — null = unknown (still
  // loading), don't grey anything; the server enforces regardless.
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  // A replacement-needed job holds every CCR handoff — the assign control and
  // the scope editor's CCR buttons — until the plate is on the job.
  const assignBlocked = ccrAssignBlockReason(j.replacementDecision, j.replacementVehicle);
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
      <JobDetailHeader
        job={j}
        date={date}
        slotKey={slotKey}
        slotLabel={slotLabel}
        handleSave={handleSave}
        onCancelJob={handleCancelJob}
      />

      {/* Two-column card layout */}
      {/* Left card wider (3/5) so the Workshop rows fit Assign to CCR +
          Ready to Return; Vehicle & Notes narrows to 2/5. */}
      <div className="grid gap-4 lg:grid-cols-5">
        <JobDetailsCard
          job={j}
          slotKey={slotKey}
          canEdit={canEdit}
          assignBlocked={assignBlocked}
          handleSave={handleSave}
          setSendTarget={setSendTarget}
          onShowHistory={() => setShowHistory(true)}
        />
        <VehicleNotesCard
          job={j}
          canEdit={canEdit}
          handleSave={handleSave}
          onShowReplHistory={() => setShowReplHistory(true)}
        />
      </div>

      <RunnerProgressSection jobId={j.id} workshopScopes={j.workshopScopes ?? []} latestJobRef={j.latestJobRef} />

      {/* Claim / Allowance — read-only mirror of the mobile form's claim
          section, so Finance can review the claimed amounts on the job. */}
      <ClaimAllowanceCard jobId={j.id} />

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
