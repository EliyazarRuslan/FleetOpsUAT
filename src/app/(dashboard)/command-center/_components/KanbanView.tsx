'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import KanbanBoard from '@/components/command-center/KanbanBoard';
import type { JobExpandData } from '@/components/command-center/JobExpandModal';

import type { DetailingJob, ReturnedJob, WaitlistJob } from '../_lib/types';
import { TIMED_SLOT_META } from '../_lib/constants';

interface BreakdownLite {
  id: string;
  summary?: string | null;
  urgency?: string | null;
  severity?: string;
  assignedCce?: string | null;
  vehicle?: { vehicleNumber?: string | null; cceOwner?: string | null } | null;
}

interface KanbanViewProps {
  detail: { slots: Record<string, DetailingJob[]>; returned?: ReturnedJob[] };
  /** The date the planner is currently showing (YYYY-MM-DD) — dropped cards land on THIS board. */
  date: string;
  waitlist: WaitlistJob[];
  breakdowns: BreakdownLite[];
  setExpandedKanbanJob: (job: JobExpandData | null) => void;
  setExpandedId: (id: string | null) => void;
  switchToTableView: () => void;
}

/** Column setup + drag/drop wiring for the Kanban view. */
export default function KanbanView({
  detail,
  date,
  waitlist,
  breakdowns,
  setExpandedKanbanJob,
  setExpandedId,
  switchToTableView,
}: KanbanViewProps) {
  const queryClient = useQueryClient();
  return (
    <KanbanBoard
      columns={[
        ...TIMED_SLOT_META.map((sm) => ({
          key: sm.key,
          label: sm.label,
          tone: 'slot' as const,
          dropKey: sm.key,
          draggable: true,
          maxSlots: sm.maxSlots,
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
          label: 'Ready To Return',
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
          label: 'Wait List',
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
        {
          key: 'RETURNS',
          label: 'Open Rental',
          tone: 'neutral' as const,
          dropKey: 'RETURNS',
          draggable: true,
          jobs: (detail.slots.RETURNS ?? []).map((j) => ({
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
          key: 'BREAKDOWN',
          label: 'Breakdown',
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
        const timedJob = TIMED_SLOT_META
          .flatMap((sm) => detail.slots[sm.key] ?? [])
          .find((j) => j.id === id);
        const returnsJob = (detail.slots.RETURNS ?? []).find((j) => j.id === id);
        const readyReturnJob = (detail.returned ?? []).find((j) => j.id === id);
        const wl = waitlist.find((w) => w.id === id);
        const source = timedJob ?? returnsJob ?? readyReturnJob;
        if (source) {
          const slotLabel = TIMED_SLOT_META.find((m) => source && (detail.slots[m.key] ?? []).includes(source))?.label
            ?? (returnsJob ? 'Open Rental' : readyReturnJob ? 'Ready To Return' : null);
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
          setExpandedId(id);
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
          // Timed slots + Returns are scoped to the board being viewed — pin
          // jobDate to THAT date so a card dropped on tomorrow's board lands
          // on tomorrow, not today (previous behavior hardcoded today).
          if (targetKey === '0930' || targetKey === '1130' || targetKey === '1330' || targetKey === 'RETURNS') {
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
          toast.success(`Moved to ${targetKey === 'WAITLIST' ? 'Wait List' : targetKey === 'RETURNS' ? 'Open Rental' : targetKey === 'READY_RETURN' ? 'Ready To Return' : targetKey}`);
          queryClient.invalidateQueries({ queryKey: ['detailing'] });
          queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Move failed');
        }
      }}
    />
  );
}
