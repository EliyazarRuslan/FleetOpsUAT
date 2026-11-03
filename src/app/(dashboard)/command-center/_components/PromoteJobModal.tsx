'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import PromoteModal from '@/components/command-center/PromoteModal';
import type { DetailingJob, DetailingResponse, WaitlistJob } from '../_lib/types';
import { EXTRA_BACKLOG_SLOT_META, SLOT_META } from '../_lib/constants';
import { slotBooked } from '../_lib/boardCounts';

interface SlotMetaLike {
  key: string;
  label: string;
  maxSlots?: number;
}

type LaneBoard = { slots: Record<string, DetailingJob[]>; slotBooked?: Record<string, number> } | undefined;

/** Remaining capacity per timed lane, per date — dates without data are skipped.
 *  Booked uses the shared rule (done jobs still hold their place), the same
 *  count the server guard checks before diverting to the Wait List. */
function remainingCapacityByDate(
  sources: ReadonlyArray<readonly [iso: string, board: LaneBoard]>,
  timedSlots: SlotMetaLike[],
): Record<string, Record<string, number>> {
  const capacityByDate: Record<string, Record<string, number>> = {};
  for (const [iso, source] of sources) {
    if (!source) continue;
    const remaining: Record<string, number> = {};
    for (const m of timedSlots) {
      const used = slotBooked(source.slotBooked, m.key, source.slots[m.key]?.length ?? 0);
      remaining[m.key] = (m.maxSlots ?? 0) - used;
    }
    capacityByDate[iso] = remaining;
  }
  return capacityByDate;
}

interface PromoteJobModalProps {
  job: WaitlistJob;
  date: string;
  todayBoard: DetailingResponse['data'] | undefined;
  tomorrowIso: string;
  tomorrowBoard: DetailingResponse['data'] | undefined;
  /** Timed lanes with Traffic's live capacities applied. */
  timedSlots: SlotMetaLike[];
  /** detailing::promote-past-cutoff — unlocks past-cutoff slots with a reason. */
  canOverrideCutoff: boolean;
  onClose: () => void;
}

/**
 * Promote a Wait List / rail job onto a dated slot. Wraps PromoteModal with
 * today's + tomorrow's remaining capacity and the PATCH that moves the job.
 */
export default function PromoteJobModal({
  job,
  date,
  todayBoard,
  tomorrowIso,
  tomorrowBoard,
  timedSlots,
  canOverrideCutoff,
  onClose,
}: PromoteJobModalProps) {
  const queryClient = useQueryClient();
  const capacityByDate = remainingCapacityByDate(
    [[date, todayBoard], [tomorrowIso, tomorrowBoard]],
    timedSlots,
  );
  // Capped timed slots first, then the uncapped rail lanes — those carry no
  // maxSlots, so the modal renders them as always-available rather than
  // computing a remaining count they don't have.
  const slotMeta = [
    ...timedSlots.flatMap((m) =>
      m.maxSlots == null ? [] : [{ key: m.key, label: m.label, maxSlots: m.maxSlots }],
    ),
    ...EXTRA_BACKLOG_SLOT_META.map((m) => ({ key: m.key, label: m.label })),
  ];

  const confirmPromote = async (targetDate: string, targetSlot: string, overrideReason?: string) => {
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: job.id,
          timeSlot: targetSlot,
          jobDate: targetDate,
          ...(overrideReason ? { overrideCutoff: true, overrideReason } : {}),
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Promote failed');
      }
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Promote failed');
      const label = SLOT_META.find((m) => m.key === targetSlot)?.label ?? targetSlot;
      toast.success(`Promoted${overrideReason ? ' (past cutoff)' : ''} to ${label} · ${targetDate}`);
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Promote failed');
    }
  };

  return (
    <PromoteModal
      vehicleNumber={job.vehicleNumber}
      currentDate={(job.jobDate ?? '').slice(0, 10)}
      capacityByDate={capacityByDate}
      slotMeta={slotMeta}
      canOverrideCutoff={canOverrideCutoff}
      onClose={onClose}
      onConfirm={confirmPromote}
    />
  );
}
