'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import KanbanBoard from '@/components/command-center/KanbanBoard';
import type { JobExpandData } from '@/components/command-center/JobExpandModal';

import type { DetailingJob, WaitlistJob } from '../_lib/types';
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
  detail: { slots: Record<string, DetailingJob[]> };
  waitlist: WaitlistJob[];
  breakdowns: BreakdownLite[];
  setExpandedKanbanJob: (job: JobExpandData | null) => void;
  setExpandedId: (id: string | null) => void;
  switchToTableView: () => void;
}

/** Returns today's date in YYYY-MM-DD form. Lives outside JSX so it cannot
 * participate in SSR/hydration mismatches. */
function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Column setup + drag/drop wiring for the Kanban view. */
export default function KanbanView({
  detail,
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
        const wl = waitlist.find((w) => w.id === id);
        const source = timedJob ?? returnsJob;
        if (source) {
          const slotLabel = TIMED_SLOT_META.find((m) => source && (detail.slots[m.key] ?? []).includes(source))?.label
            ?? (returnsJob ? 'Open Rental' : null);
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
          const body: Record<string, unknown> = { id: jobId, timeSlot: targetKey };
          // Timed slots + Returns are today-scoped in the UI — pin jobDate so
          // moved cards land on today's board, not their original date.
          if (targetKey === '0930' || targetKey === '1130' || targetKey === '1330' || targetKey === 'RETURNS') {
            // Computed inside async event handler — never runs during SSR/hydration.
            body.jobDate = todayIsoDate();
          }
          const res = await fetch('/api/detailing', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.error || 'Move failed');
          toast.success(`Moved to ${targetKey === 'WAITLIST' ? 'Wait List' : targetKey === 'RETURNS' ? 'Open Rental' : targetKey}`);
          queryClient.invalidateQueries({ queryKey: ['detailing'] });
          queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Move failed');
        }
      }}
    />
  );
}
