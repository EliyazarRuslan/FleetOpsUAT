'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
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
    mutationFn: async () => {
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, timeSlot: lane, duplicateOf: target.jobId }),
      });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(failed.error || 'Duplicate failed');
      }
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!json.success) throw new Error(json.error || 'Duplicate failed');
    },
    onSuccess: () => {
      toast.success(`Duplicated ${target.vehicleNumber ?? 'job'} into ${RENTAL_STATE_LABEL[lane]}`);
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Duplicate failed'),
  });

  return (
    <Dialog
      isOpen
      onClose={onClose}
      size="sm"
      ariaLabel={`Duplicate ${target.vehicleNumber ?? 'job'}`}
      blockBackdropClose={mutation.isPending}
      header={
        <div>
          <p className="text-2xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">Duplicate job</p>
          <p className="font-mono text-base font-semibold text-charcoal">{target.vehicleNumber ?? '—'}</p>
        </div>
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="command" size="md" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" size="md" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={mutation.isPending}>
            Duplicate into {RENTAL_STATE_LABEL[lane]}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 px-6 py-4">
        <p className="text-xs text-neutral-500">
          Same vehicle and customer. Now in <span className="font-semibold text-charcoal">{RENTAL_STATE_LABEL[target.lane]}</span> — pick
          where the copy goes.
        </p>
        <div role="radiogroup" aria-label="Duplicate into" className="flex flex-col gap-2">
          {choices.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lane === l}
              onClick={() => setLane(l)}
              className={cn(
                'interactive rounded-lg border px-3 py-2.5 text-left transition-colors',
                lane === l
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)]'
                  : 'border-neutral-200 hover:border-[var(--color-primary)]/50',
              )}
            >
              <span className="block text-sm font-semibold text-charcoal">{RENTAL_STATE_LABEL[l]}</span>
              <span className="block text-xs text-neutral-500">{LANE_HINT[l]}</span>
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
