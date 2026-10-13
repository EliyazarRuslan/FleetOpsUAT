'use client';

import { useQueryClient } from '@tanstack/react-query';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import { slotLabelOf } from '../_lib/constants';
import { normalizeWorkshopScopes, withPairSeqs } from '../_lib/workshopScopes';
import type { JobDetailResponse, SendTarget } from '../_lib/types';

interface JobSendToRunnerModalProps {
  target: SendTarget;
  handleSave: (id: string, key: string, value: string) => void;
  onClose: () => void;
}

/**
 * CCR/SRT handoff for a job opened from a case surface. Wraps the shared
 * SendToRunnerModal with the write-back that pins the assignment to the
 * workshop pair it was launched from.
 */
export default function JobSendToRunnerModal({ target, handleSave, onClose }: JobSendToRunnerModalProps) {
  const queryClient = useQueryClient();
  const { job, timeSlot, scope, pairIndex, currentCcr } = target;

  // Only a recovery job's ORIGINAL scope (visit seq 1) hands off as a
  // BREAKDOWN (SRT roster + case dispatch). Later-added scopes are detailing
  // work — DETAILING link + job-keyed dispatch, so the case's Recovery-tab
  // ownership stays with the recovery SRT.
  const pairSeq =
    pairIndex != null
      ? withPairSeqs(normalizeWorkshopScopes(job.workshopScopes))[pairIndex]?.seq ?? null
      : null;
  const jobType =
    timeSlot === 'BREAKDOWN' && (pairSeq == null || pairSeq <= 1)
      ? 'BREAKDOWN'
      : 'DETAILING';

  return (
    <SendToRunnerModal
      jobId={job.id}
      jobType={jobType}
      vehicleNumber={job.vehicleNumber}
      defaultName={currentCcr || job.pickUpBy || job.jobPic}
      defaultPhone={job.contactNumber}
      defaultTimeSlot={slotLabelOf(timeSlot)}
      defaultAddress={job.address}
      company={job.company}
      jobScope={scope ?? job.jobScope}
      pairSeq={pairSeq}
      onClose={onClose}
      onAssigned={(runnerName, runnerEmail) => {
        if (pairIndex == null) return;
        // Re-read from the live cache — the modal can sit open past a
        // background refetch, and writing back from the open-time snapshot
        // would drop interim edits.
        const live = queryClient.getQueryData<JobDetailResponse>(['detailing-job', job.id]);
        const pairs = normalizeWorkshopScopes((live?.data.job ?? job).workshopScopes).map((p) => ({ ...p }));
        const base = pairs[pairIndex];
        if (!base) return;
        // A fresh assignment resets the pair's live state; only the failure
        // history carries over.
        pairs[pairIndex] = {
          workshop: base.workshop,
          scope: base.scope,
          ...(base.seq ? { seq: base.seq } : {}),
          ccr: runnerName,
          ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
          ...(base.failures?.length ? { failures: base.failures } : {}),
          dispatchedAt: new Date().toISOString(),
        };
        const [assigned] = pairs.splice(pairIndex, 1);
        pairs.unshift(assigned);
        handleSave(job.id, 'workshopScopes', JSON.stringify(pairs));
      }}
    />
  );
}
