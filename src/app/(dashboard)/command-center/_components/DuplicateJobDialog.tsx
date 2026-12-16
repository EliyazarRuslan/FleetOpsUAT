'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { RENTAL_GROUP_SLOTS, RENTAL_STATE_LABEL, type RentalState } from '@/lib/rentalState';

export interface DuplicateTarget {
  jobId: string;
  /** The lane the original sits in — shown, but not offered. */
  lane: RentalState;
  vehicleNumber: string | null;
}

const LANE_HINT: Record<RentalState, string> = {
  OPEN_RENTAL: 'Deliver the rental vehicle to the customer',
  CLOSE_RENTAL: 'Collect the rental vehicle back',
  SAFEKEEPING: 'Hold the vehicle for the customer',
};

async function postDuplicate(date: string, lane: RentalState, jobId: string) {
  const res = await fetch('/api/detailing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, timeSlot: lane, duplicateOf: jobId }),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error || 'Duplicate failed');
  }
  const json = (await res.json()) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Duplicate failed');
}

/**
 * Duplicate a rental-section job into another rental lane — the same vehicle
 * and customer, e.g. one job for the Open Rental and one for the Close
 * Rental, without retyping. The CCE picks the lane; the server copies the
 * customer / vehicle facts from the original (never the replacement, visits,
 * photos or status) and gives the copy its own job ref.
 */
export default function DuplicateJobDialog({
  target,
  date,
  onClose,
}: {
  target: DuplicateTarget;
  date: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const choices = RENTAL_GROUP_SLOTS.filter((l) => l !== target.lane);
  const [lane, setLane] = useState<RentalState>(choices[0]);

  const mutation = useMutation({
    mutationFn: () => postDuplicate(date, lane, target.jobId),
    onSuccess: () => {
      toast.success(`Duplicated ${target.vehicleNumber ?? 'job'} into ${RENTAL_STATE_LABEL[lane]}`);
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Duplicate failed'),
  });

  return (
    <Modal
      open
      onClose={mutation.isPending ? () => {} : onClose}
      size="sm"
      title={modalTitle('Duplicate job', target.vehicleNumber)}
      description={`Same vehicle and customer. Now in ${RENTAL_STATE_LABEL[target.lane]} — pick where the copy goes.`}
      footer={
        <ModalFooter
          primaryLabel={`Duplicate into ${RENTAL_STATE_LABEL[lane]}`}
          onPrimary={() => mutation.mutate()}
          loading={mutation.isPending}
        />
      }
    >
      <div role="radiogroup" aria-label="Duplicate into" className="flex flex-col gap-2">
        {choices.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={lane === l}
            onClick={() => setLane(l)}
            className={cn(
              // flat-allow: selectable lane option
              'interactive dashboard-touch rounded-md border px-3 py-2.5 text-left transition-colors',
              lane === l
                ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)]'
                : 'border-neutral-200 hover:border-[var(--color-primary)]/50',
            )}
          >
            <span className="block text-sm font-semibold text-ink">{RENTAL_STATE_LABEL[l]}</span>
            <span className="block text-xs text-neutral-500">{LANE_HINT[l]}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
