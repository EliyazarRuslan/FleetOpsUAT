'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import KanbanBoard from '@/components/command-center/KanbanBoard';
import type { JobExpandData } from '@/components/command-center/JobExpandModal';

import type { DetailingJob, ReturnedJob, WaitlistJob } from '../_lib/types';
import { SLOT_META } from '../_lib/constants';
import { slotBooked } from '../_lib/boardCounts';
import type { OpenBreakdownCase } from '../_lib/useBoardSideData';
import { slotRangeLabel } from '../_lib/slotLabel';
import { RENTAL_GROUP_SLOTS, rentalLaneBuckets } from '@/lib/rentalState';

/** The uncapped, cross-day lanes that get their own Kanban column, in rail
 *  order. Sourced from SLOT_META so labels can't drift from the table view. */
const UNTIMED_LANE_KEYS: string[] = [...RENTAL_GROUP_SLOTS, 'TEST_DRIVE'];
const UNTIMED_LANE_META = UNTIMED_LANE_KEYS.flatMap((key) => {
  const meta = SLOT_META.find((m) => m.key === key);
  return meta ? [meta] : [];
});

interface KanbanViewProps {
  detail: { slots: Record<string, DetailingJob[]>; returned?: ReturnedJob[]; slotBooked?: Record<string, number> };
  /** Timed lanes with Traffic's live capacities — same list the table uses. */
  timedSlots: { key: string; label: string; maxSlots?: number }[];
  /** The date the planner is currently showing (YYYY-MM-DD) — dropped cards land on THIS board. */
  date: string;
  waitlist: WaitlistJob[];
  /** Open breakdown cases (cancelled-source cases already dropped). */
  breakdowns: OpenBreakdownCase[];
  setExpandedKanbanJob: (job: JobExpandData | null) => void;
  setExpandedId: (id: string | null) => void;
  switchToTableView: () => void;
}

/** Column setup + drag/drop wiring for the Kanban view. */
/** Jobs for a board lane; the rental lanes fold in legacy RETURNS rows by plate. */
function boardLaneJobs(slots: Record<string, DetailingJob[]>) {
  const rental: Record<string, DetailingJob[]> = rentalLaneBuckets(slots);
  return (key: string): DetailingJob[] => rental[key] ?? slots[key] ?? [];
}

export default function KanbanView({
  detail,
  timedSlots,
  date,
  waitlist,
  breakdowns,
  setExpandedKanbanJob,
  setExpandedId,
  switchToTableView,
}: KanbanViewProps) {
  const queryClient = useQueryClient();
  const laneJobs = boardLaneJobs(detail.slots);
  return (
    <KanbanBoard
      columns={[
        ...timedSlots.map((sm) => ({
          key: sm.key,
          label: slotRangeLabel(sm.label),
          tone: 'slot' as const,
          dropKey: sm.key,
          draggable: true,
          maxSlots: sm.maxSlots,
          booked: slotBooked(detail.slotBooked, sm.key, (detail.slots[sm.key] ?? []).length),
          jobs: (detail.slots[sm.key] ?? []).map((j) => ({
            id: j.id,
            vehicleNumber: j.vehicleNumber,
            company: j.company,
            jobScope: j.jobScope,
            jobPic: j.jobPic,
            status: j.status,
            taskStatus: j.taskStatus,
            replacementVehicle: j.replacementVehicle,
          })),
        })),
        {
          // Ready To Return — mirror of the table view's section. Accepts
          // drops (drop = status → READY_RETURN, same as the RTR button);
          // dragging a card OUT reopens it (status → PENDING, same as the
          // Reopen button) into the target column. COMPLETED jobs sink to
          // the bottom so pending returns stay on top.
          key: 'READY_RETURN',
          label: 'Ready to return',
          tone: 'neutral' as const,
          dropKey: 'READY_RETURN',
          draggable: true,
          jobs: [...(detail.returned ?? [])]
            .sort((a, b) => Number(a.status === 'COMPLETED') - Number(b.status === 'COMPLETED'))
            .map((j) => ({
            id: j.id,
            vehicleNumber: j.vehicleNumber,
            company: j.company,
            jobScope: j.jobScope,
            jobPic: j.jobPic,
            status: j.status,
            replacementVehicle: j.replacementVehicle,
          })),
        },
        {
          key: 'WAITLIST',
          label: 'Wait list',
          tone: 'waitlist' as const,
          dropKey: 'WAITLIST',
          draggable: true,
          jobs: waitlist.map((w) => ({
            id: w.id,
            vehicleNumber: w.vehicleNumber,
            company: w.company,
            jobScope: w.jobScope,
            jobPic: w.jobPic,
            status: w.status,
            replacementVehicle: w.replacementVehicle,
          })),
        },
        // Open Rental / Close Rental / Safekeeping and Test Drive are the uncapped cross-day lanes —
        // same neutral treatment, no maxSlots, drops allowed.
        ...UNTIMED_LANE_META.map((lane) => ({
          key: lane.key,
          label: lane.label,
          tone: 'neutral' as const,
          dropKey: lane.key,
          draggable: true,
          jobs: laneJobs(lane.key).map((j) => ({
            id: j.id,
            vehicleNumber: j.vehicleNumber,
            company: j.company,
            jobScope: j.jobScope,
            jobPic: j.jobPic,
            status: j.status,
            replacementVehicle: j.replacementVehicle,
          })),
        })),
        {
          // Breakdown CASES (all dates) — the KPI tile's number, labelled the
          // same. The table's "Breakdown jobs" panel lists planner jobs in the
          // Breakdown lane instead, so the two can differ.
          key: 'BREAKDOWN',
          label: 'Open breakdown cases',
          tone: 'breakdown' as const,
          draggable: false,
          jobs: breakdowns.map((b) => ({
            id: b.id,
            vehicleNumber: b.vehicle?.vehicleNumber ?? null,
            company: null,
            jobScope: b.summary ?? null,
            jobPic: b.assignedCce ?? b.vehicle?.cceOwner ?? null,
            status: b.urgency || b.severity || 'OPEN',
          })),
        },
      ]}
      onCardClick={(id) => {
        // Every column backed by `slots` — timed lanes plus the uncapped ones.
        // Carry each job's lane label along so the lookup stays one pass.
        const slotHit = [...timedSlots, ...UNTIMED_LANE_META]
          .flatMap((sm) => laneJobs(sm.key).map((job) => ({ job, label: sm.label })))
          .find((entry) => entry.job.id === id);
        const readyReturnJob = (detail.returned ?? []).find((j) => j.id === id);
        const wl = waitlist.find((w) => w.id === id);
        const source = slotHit?.job ?? readyReturnJob;
        if (source) {
          const slotLabel = slotHit?.label ?? (readyReturnJob ? 'Ready To Return' : null);
          setExpandedKanbanJob({
            id: source.id,
            vehicleNumber: source.vehicleNumber,
            vehicleModel: source.vehicleModel,
            company: source.company,
            jobScope: source.jobScope,
            jobPic: source.jobPic,
            status: source.status,
            taskStatus: source.taskStatus,
            replacementVehicle: source.replacementVehicle,
            replacementVehicleModel: source.replacementVehicleModel,
            rplVehLocation: source.rplVehLocation,
            pickUpBy: source.pickUpBy,
            retBy: source.retBy,
            remarks: source.remarks,
            contactNumber: source.contactNumber,
            username: source.username,
            address: source.address,
            sendToWorkshop: source.sendToWorkshop,
            jobTime: source.jobTime,
            timeSlotLabel: slotLabel,
            photoUrls: source.photoUrls ?? [],
          });
        } else if (wl) {
          setExpandedKanbanJob({
            id: wl.id,
            vehicleNumber: wl.vehicleNumber,
            vehicleModel: wl.vehicleModel,
            company: wl.company,
            jobScope: wl.jobScope,
            jobPic: wl.jobPic,
            status: wl.status,
            taskStatus: wl.taskStatus,
            replacementVehicle: wl.replacementVehicle,
            timeSlotLabel: 'Wait List',
          });
        } else {
          // A breakdown case card opens its planner job's row on the table.
          const bdCase = breakdowns.find((b) => b.id === id);
          setExpandedId(bdCase?.sourceDetailingJobId ?? id);
          switchToTableView();
        }
      }}
      onMove={async ({ jobId, sourceKey, targetKey }) => {
        if (sourceKey === targetKey) return;
        try {
          // Ready To Return is a STATUS move, not a slot move — the job keeps
          // its slot and surfaces in the Ready To Return section instead.
          const body: Record<string, unknown> =
            targetKey === 'READY_RETURN'
              ? { id: jobId, status: 'READY_RETURN' }
              : { id: jobId, timeSlot: targetKey };
          // Dragging OUT of Ready To Return reopens the job (same as the
          // Reopen button) — without the status reset it would stay in the
          // returned list and never appear in the target column.
          if (sourceKey === 'READY_RETURN' && targetKey !== 'READY_RETURN') {
            body.status = 'PENDING';
          }
          // Timed slots + the uncapped lanes are scoped to the board being
          // viewed — pin jobDate to THAT date so a card dropped on tomorrow's
          // board lands on tomorrow, not today.
          if (timedSlots.some((m) => m.key === targetKey) || UNTIMED_LANE_KEYS.includes(targetKey)) {
            body.jobDate = date;
          }
          const res = await fetch('/api/detailing', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error((errJson as { error?: string }).error || 'Move failed');
          }
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.error || 'Move failed');
          const moveLabel = targetKey === 'READY_RETURN'
            ? 'Ready To Return'
            : SLOT_META.find((m) => m.key === targetKey)?.label ?? targetKey;
          toast.success(`Moved to ${moveLabel}`);
          queryClient.invalidateQueries({ queryKey: ['detailing'] });
          queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Move failed');
        }
      }}
    />
  );
}
