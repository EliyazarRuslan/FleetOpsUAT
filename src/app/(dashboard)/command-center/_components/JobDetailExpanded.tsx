'use client';

import { useState } from 'react';
import type { DetailingJob, SendTarget } from '../_lib/types';
import { s } from '../_lib/constants';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import { useEditableFields } from '@/hooks/useEditableFields';
import ClaimAllowanceCard from './ClaimAllowanceCard';
import JobJourneyTimeline from './JobJourneyTimeline';
import JobHistoryModal from './JobHistoryModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { logJobAction } from '../_lib/jobActionLog';
import ReplacementHistoryModal from '@/components/replacements/ReplacementHistoryModal';
import JobDetailHeader from './job-detail/JobDetailHeader';
import JobDetailsCard from './job-detail/JobDetailsCard';
import VehicleNotesCard from './job-detail/VehicleNotesCard';
import SameTripCard from './job-detail/SameTripCard';
import RunnerProgressSection from './job-detail/RunnerProgressSection';
import BackToBackPanel from './job-detail/BackToBackPanel';
import RecordSection from '@/components/ui/record/RecordSection';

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
 * Full-width expanded job detail (flat layout) — a header band with the 36px
 * command bar, Job details (3fr) beside Vehicle and notes, Same trip and Claim
 * and allowance (2fr; stacked below 80rem), CCR/SRT progress and Job journey. Shared by the slot
 * panels and the Ready to return section so both expand identically.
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
  const [cancelPending, setCancelPending] = useState(false);
  // Field-level edit grants for the current user — null = unknown (still
  // loading), don't grey anything; the server enforces regardless.
  const editableFields = useEditableFields('detailing');
  const canEdit = (field: string) => editableFields === null || editableFields.has(field);
  // A replacement-needed job holds every CCR handoff — the assign control and
  // the scope editor's CCR buttons — until the plate is on the job.
  const assignBlocked = ccrAssignBlockReason(j.replacementDecision, j.replacementVehicle);
  const hasActiveLink = Boolean(j.activeRunnerCount && j.activeRunnerCount > 0);
  /** Cancel the JOB (status → CANCELLED) — opens the reason dialog first; the
   *  reason lands in the job's History and on the planner's cancelled rail.
   *  Any active CCR/SRT link is revoked too so the runner can't keep acting
   *  on a dead job. Reopen job undoes. */
  const handleCancelJob = () => setCancelPending(true);
  const confirmCancelJob = ({ reason }: { reason: string }) => {
    setCancelPending(false);
    // Stage the status flip first (optimistic cache write + debounced PATCH)
    // so the board reacts immediately; the reason row is written alongside,
    // best-effort — a failed history write never blocks the cancel.
    handleSave(j.id, 'status', 'CANCELLED');
    void logJobAction(j.id, 'JOB_CANCELLED', reason, s(j.vehicleNumber) || null);
    if (hasActiveLink) {
      fetch('/api/runner/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: j.id, mode: 'CANCEL' }),
      }).catch((e) => console.error('[cancel job] link revoke failed:', e));
    }
  };
  return (
    <div className="cc-dense-fields border-t border-[var(--color-warm-border)] bg-surface-raised">
      <JobDetailHeader
        canEditAgreement={canEdit('agreementNo')}
        job={j}
        date={date}
        slotKey={slotKey}
        slotLabel={slotLabel}
        handleSave={handleSave}
        onCancelJob={handleCancelJob}
      />
      <ConfirmDialog
        open={cancelPending}
        onClose={() => setCancelPending(false)}
        onConfirm={confirmCancelJob}
        variant="danger"
        title={`Cancel job ${s(j.vehicleNumber) || ''}?`}
        description={
          hasActiveLink
            ? 'The job moves to the Cancelled rail and the active CCR/SRT link is revoked. The reason is recorded in the job history; Reopen job undoes the cancel.'
            : 'The job moves to the Cancelled rail. The reason is recorded in the job history; Reopen job undoes the cancel.'
        }
        reason={{ label: 'Reason for cancelling', placeholder: 'e.g. customer called off the appointment' }}
        confirmLabel="Cancel job"
        cancelLabel="Keep job"
      />

      {/* Flat body: stacked with a rule between until 80rem (at 1024 the
          workshop rows and the readings table need the full width), then
          3fr / 2fr split by one 1px rule. Left: Job details. Right: Vehicle
          and notes, Same trip, Claim and allowance — each a section with its
          own bottom rule. */}
      <div className="flat-cols flat-cols-detail">
        <JobDetailsCard
          job={j}
          slotKey={slotKey}
          canEdit={canEdit}
          assignBlocked={assignBlocked}
          handleSave={handleSave}
          setSendTarget={setSendTarget}
          onShowHistory={() => setShowHistory(true)}
        />
        <div className="min-w-0">
          <VehicleNotesCard
            job={j}
            slotKey={slotKey}
            canEdit={canEdit}
            handleSave={handleSave}
            onShowReplHistory={() => setShowReplHistory(true)}
          />
          {/* Same trip — jobs that are one trip pay the CCR once; hides itself
              when the database has no same_trip_id column. */}
          <SameTripCard jobId={j.id} />
          {/* Claim and allowance — read-only mirror of the mobile form's claim
              section, so Finance can review the claimed amounts on the job. */}
          <ClaimAllowanceCard jobId={j.id} jobLabel={j.latestJobRef ?? j.detailId ?? undefined} />
        </div>
      </div>

      {/* Back-To-Back (R handed back, B collected instead of replacement A) —
          only on the source job and the B job; renders nothing otherwise. */}
      <BackToBackPanel jobId={j.id} />

      <RunnerProgressSection jobId={j.id} workshopScopes={j.workshopScopes ?? []} latestJobRef={j.latestJobRef} />

      {/* Job journey — full movement history: created,
          carried-forward hops, reschedules, return. */}
      <RecordSection title="Job journey">
        <JobJourneyTimeline jobId={j.id} />
      </RecordSection>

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
