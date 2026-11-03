'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import BacklogRail from '@/components/command-center/BacklogRail';
import type { CancelledJob, DetailingResponse, SendTarget, WaitlistJob } from '../_lib/types';
import { RENTAL_LANE_META, slotLabelOf } from '../_lib/constants';
import { RENTAL_SECTION_SLOTS, rentalLaneBuckets, type RentalState } from '@/lib/rentalState';
import JobDetailExpanded from './JobDetailExpanded';
import ReasonDialog from './ReasonDialog';
import DuplicateJobDialog, { type DuplicateTarget } from './DuplicateJobDialog';
import JobHistoryModal from './JobHistoryModal';
import { matchesPic } from '@/components/command-center/backlog/backlogFilters';
import { logJobAction } from '../_lib/jobActionLog';

/** The uncapped, cross-day rail lanes — the merged Open / Close Rental lane
 *  and Test Drive. Jobs here can be promoted onto a timed slot, and their rows
 *  expand into the same detail panel a slot row does. */
/** Rail lanes other than the Wait List: the rental section (incl. legacy RETURNS) and Test Drive. */
const UNTIMED_RAIL_SLOTS = [...RENTAL_SECTION_SLOTS, 'TEST_DRIVE'] as const;

interface BacklogRailSectionProps {
  /** Board data; the rail renders nothing until the first fetch lands. */
  detail: DetailingResponse['data'] | undefined;
  date: string;
  waitlist: WaitlistJob[];
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  canReopen: boolean;
  reopeningId: string | null;
  /** A cancelled-lane row asked to be reopened — the page confirms first. */
  onReopen: (job: CancelledJob) => void;
  openSignal: number;
  /** A Wait List / rail row asked to be promoted onto a timed slot. */
  onPromote: (job: WaitlistJob) => void;
  /** The board's Job PIC filter ('' = everyone) — applied to every backlog list. */
  picFilter?: string;
  /** The board's search ('' = none) — it filters the board's lane lists. */
  search?: string;
}

/** Keep only rows whose PIC matches the board filter (same rule as the board query). */
function byPic<T extends { jobPic?: string | null }>(rows: readonly T[], picFilter: string): T[] {
  return picFilter.trim() ? rows.filter((r) => matchesPic(r.jobPic, picFilter)) : [...rows];
}

/**
 * BACKLOG: WAIT LIST / RENTAL (inline above Breakdown Jobs). Rail rows open
 * the SAME panel as a slot row. The renderer lives here because this page owns
 * DetailingJob and the send/revoke/dispatch modal state the panel drives.
 */
export default function BacklogRailSection({
  detail,
  date,
  waitlist,
  expandedId,
  setExpandedId,
  handleSave,
  setSendTarget,
  canReopen,
  reopeningId,
  onReopen,
  openSignal,
  onPromote,
  picFilter = '',
  search = '',
}: BacklogRailSectionProps) {
  const queryClient = useQueryClient();
  // Wait List cancel target (job id) — the reason dialog is open while set.
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [duplicateTarget, setDuplicateTarget] = useState<DuplicateTarget | null>(null);
  // Wait List / Cancelled row opened — those rows have no inline panel, so
  // the job's history opens in a dialog.
  const [historyJobId, setHistoryJobId] = useState<string | null>(null);
  if (!detail) return null;
  const slots = detail.slots;
  // Open / Close / Safekeeping, legacy RETURNS rows folded in by their plate.
  const rentalBuckets = rentalLaneBuckets(slots);
  const cancelledRows = byPic(detail.cancelled ?? [], picFilter);
  const waitlistRows = byPic(waitlist, picFilter);
  const historyPlate =
    waitlist.find((w) => w.id === historyJobId)?.vehicleNumber
    ?? (detail.cancelled ?? []).find((c) => c.id === historyJobId)?.vehicleNumber
    ?? null;

  // Wait List cancel: same reason dialog as the job-detail Cancel, so every
  // cancelled job on the rail carries a reason.
  const cancelWaitlistJob = (id: string) => setCancelTarget(id);
  const cancelTargetLabel = waitlist.find((w) => w.id === cancelTarget)?.vehicleNumber || 'this job';
  const confirmCancelWaitlistJob = async (reason: string) => {
    const id = cancelTarget;
    setCancelTarget(null);
    if (!id) return;
    const plate = waitlist.find((w) => w.id === id)?.vehicleNumber || null;
    const label = plate || 'this job';
    void logJobAction(id, 'JOB_CANCELLED', reason, plate);
    try {
      const res = await fetch('/api/detailing', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Cancel failed');
      toast.success(`${label} removed from Wait List`);
      queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cancel failed');
    }
  };

  const promote = (id: string) => {
    // Lookup in Wait List first, then across the untimed rail lanes.
    const waitlistJob = waitlist.find((w) => w.id === id);
    if (waitlistJob) {
      onPromote(waitlistJob);
      return;
    }
    const laneJob = UNTIMED_RAIL_SLOTS.flatMap((key) => slots[key] ?? []).find((j) => j.id === id);
    if (laneJob) {
      onPromote({
        id: laneJob.id,
        jobDate: date,
        jobPic: laneJob.jobPic,
        vehicleNumber: laneJob.vehicleNumber,
        vehicleModel: laneJob.vehicleModel,
        replacementVehicle: laneJob.replacementVehicle,
        company: laneJob.company,
        jobScope: laneJob.jobScope,
        status: laneJob.status,
        taskStatus: laneJob.taskStatus ?? '',
      });
    }
  };

  return (
    <>
    <BacklogRail
      onDuplicate={(jobId, lane) => {
        const job = rentalBuckets[lane].find((j) => j.id === jobId);
        setDuplicateTarget({ jobId, lane, vehicleNumber: job?.vehicleNumber ?? null });
      }}
      rentalLanes={RENTAL_LANE_META.map((m) => ({
        key: m.key as RentalState,
        label: m.label,
        jobs: byPic(rentalBuckets[m.key as RentalState], picFilter),
      }))}
      testDrive={byPic(slots.TEST_DRIVE ?? [], picFilter)}
      cancelled={cancelledRows}
      expandedId={expandedId}
      renderExpanded={(jobId) => {
        // DetailingJob carries no timeSlot, so the lane is whichever
        // array the row came out of.
        const hit = UNTIMED_RAIL_SLOTS.flatMap((key) =>
          (slots[key] ?? []).map((job) => ({ job, key })),
        ).find((entry) => entry.job.id === jobId);
        if (!hit) return null;
        return (
          <JobDetailExpanded
            job={hit.job}
            date={date}
            slotKey={hit.key}
            slotLabel={slotLabelOf(hit.key)}
            handleSave={handleSave}
            setSendTarget={setSendTarget}
          />
        );
      }}
      canReopen={canReopen}
      reopeningId={reopeningId}
      onReopen={(id) => {
        const job = (detail.cancelled ?? []).find((c) => c.id === id);
        if (job) onReopen(job);
      }}
      waitlist={waitlistRows.map((w) => ({
        id: w.id,
        vehicleNumber: w.vehicleNumber,
        company: w.company,
        jobScope: w.jobScope,
        status: w.status,
        jobPic: w.jobPic,
        replacementVehicle: w.replacementVehicle,
        waitingSince: w.jobDate,
        replRejected: w.replRejected,
        laneRank: w.laneRank ?? null,
      }))}
      // Toggle, matching a slot row: a second click closes the panel.
      onJobClick={(id) => setExpandedId(expandedId === id ? null : id)}
      onOpenJob={setHistoryJobId}
      openSignal={openSignal}
      onCancel={cancelWaitlistJob}
      onPromote={promote}
      runOrder={{ date, boardFiltered: Boolean(picFilter.trim() || search.trim()), picFiltered: Boolean(picFilter.trim()) }}
    />
    {cancelTarget && (
      <ReasonDialog
        title={`Cancel ${cancelTargetLabel}?`}
        message="The job leaves the Wait List and moves to the Cancelled rail. The reason is recorded in the job history; Reopen Job undoes the cancel."
        confirmLabel="Cancel job"
        tone="danger"
        onConfirm={(reason) => void confirmCancelWaitlistJob(reason)}
        onCancel={() => setCancelTarget(null)}
      />
    )}
    {historyJobId && (
      <JobHistoryModal jobId={historyJobId} vehicleNumber={historyPlate} onClose={() => setHistoryJobId(null)} />
    )}
    {duplicateTarget && (
      <DuplicateJobDialog target={duplicateTarget} date={date} onClose={() => setDuplicateTarget(null)} />
    )}
    </>
  );
}
