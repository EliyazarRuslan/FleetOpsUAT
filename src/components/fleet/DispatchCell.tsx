'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import DispatchModal from './DispatchModal';
import RecoveryTypeModal from './RecoveryTypeModal';

interface Props {
  vehicleNumber: string;
  vehicleModel?: string;
  customerName?: string;
  cceOwner?: string;
  /**
   * 'fleet' (default): Recovery + Non-Recovery dispatch for customer-assigned vehicles.
   * 'idle': Rental only — IDLE vehicles not yet assigned to a customer.
   */
  mode?: 'fleet' | 'idle';
}

/**
 * Pick detailing time slot based on wall-clock time. Server-side auto-bumps to
 * WAITLIST when slot is full, so client only needs the most-appropriate window.
 */
function pickUrgentSlot(now: Date = new Date()): string {
  const mins = now.getHours() * 60 + now.getMinutes();
  // Cutoff rules (match server):
  //   0930 assignable until 11:00
  //   1130 assignable until 14:00
  //   1330 assignable until 15:00
  if (mins < 11 * 60) return '0930';
  if (mins < 14 * 60) return '1130';
  if (mins < 15 * 60) return '1330';
  return 'WAITLIST';
}

export default function DispatchCell({ vehicleNumber, vehicleModel, customerName, cceOwner, mode = 'fleet' }: Props) {
  const [showModal, setShowModal] = useState(false);
  const [showRecoveryTypeModal, setShowRecoveryTypeModal] = useState(false);
  const queryClient = useQueryClient();

  // Non-recovery → POST /api/detailing
  const detailingMutation = useMutation({
    mutationFn: async (urgency: 'URGENT' | 'NON_URGENT') => {
      const today = new Date().toISOString().slice(0, 10);
      const timeSlot = urgency === 'URGENT' ? pickUrgentSlot() : 'WAITLIST';
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: today,
          timeSlot,
          vehicleNumber,
          vehicleModel: vehicleModel || undefined,
          company: customerName || undefined,
          jobPic: cceOwner || undefined,
          jobScope: urgency === 'URGENT' ? 'Non-Recovery · Urgent' : 'Non-Recovery · Appointment (wait list)',
          status: 'PENDING',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create detailing job');
      return json.data as { id: string; effectiveSlot: string; movedToWaitlist: boolean };
    },
    onSuccess: (data, urgency) => {
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      const slot = data.effectiveSlot === 'WAITLIST'
        ? 'Wait List'
        : `${data.effectiveSlot.slice(0, 2)}${data.effectiveSlot.slice(2)} slot`;
      toast.success(
        urgency === 'URGENT'
          ? (data.movedToWaitlist ? `${vehicleNumber} — slot full, moved to Wait List` : `${vehicleNumber} dispatched to ${slot}`)
          : `${vehicleNumber} added to Wait List`,
      );
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  // Rental → POST /api/detailing with slot=RETURNS (backing slot for Rental UI)
  const rentalMutation = useMutation({
    mutationFn: async () => {
      const today = new Date().toISOString().slice(0, 10);
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: today,
          timeSlot: 'RETURNS',
          vehicleNumber,
          vehicleModel: vehicleModel || undefined,
          company: customerName || undefined,
          jobPic: cceOwner || undefined,
          jobScope: 'Rental',
          status: 'PENDING',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create rental job');
      return json.data as { id: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      toast.success(`${vehicleNumber} → added to Rental backlog`);
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  // Recovery → POST /api/breakdowns. Accepts incidentType chosen by CCE.
  const breakdownMutation = useMutation({
    mutationFn: async (incidentType: 'ACCIDENT' | 'BREAKDOWN') => {
      const label = incidentType === 'ACCIDENT' ? 'Accident' : 'Breakdown';
      const res = await fetch('/api/breakdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleNumber,
          summary: `${label} recovery dispatch · ${customerName ?? 'customer'}`,
          severity: 'HIGH',
          towRequired: true,
          urgency: 'URGENT',
          incidentType,
          customerName: customerName || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create breakdown');
      return json.data;
    },
    onSuccess: (_data, incidentType) => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['recoveries'] });
      const label = incidentType === 'ACCIDENT' ? 'accident' : 'breakdown';
      toast.success(`${vehicleNumber} → ${label} dispatched to Recoveries`);
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const pending = detailingMutation.isPending || breakdownMutation.isPending || rentalMutation.isPending;

  function stop(e: React.MouseEvent) {
    e.stopPropagation();
  }

  return (
    <>
      <div
        className="flex items-center gap-1.5"
        onClick={stop}
        onKeyDown={(e) => e.stopPropagation()}
        role="presentation"
      >
        {mode === 'fleet' && (
          <>
            <button
              type="button"
              onClick={(e) => {
                stop(e);
                if (pending) return;
                setShowRecoveryTypeModal(true);
              }}
              disabled={pending}
              className="interactive inline-flex items-center gap-1 rounded-md border border-[var(--color-gb-alert)]/40 bg-[var(--color-gb-alert-soft)] px-2 py-1 text-xs font-semibold text-[var(--color-gb-alert)] hover:bg-[var(--color-gb-alert)]/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-gb-alert)]/40"
              title="Pick Accident or Breakdown, then dispatch → Recoveries + Command Center"
            >
              <span className="size-1.5 rounded-full bg-[var(--color-gb-alert)]" aria-hidden />
              Recovery
            </button>
            <button
              type="button"
              onClick={(e) => {
                stop(e);
                if (pending) return;
                setShowModal(true);
              }}
              disabled={pending}
              className="interactive inline-flex items-center gap-1 rounded-md border border-[var(--color-primary)]/40 bg-[var(--color-primary-50)] px-2 py-1 text-xs font-semibold text-[var(--color-primary-dark)] hover:bg-[var(--color-primary)]/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
              title="Dispatch to Command Center detailing slot"
            >
              <span className="size-1.5 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Non-Recovery
            </button>
          </>
        )}
        {mode === 'idle' && (
          <button
            type="button"
            onClick={(e) => {
              stop(e);
              if (pending) return;
              rentalMutation.mutate();
            }}
            disabled={pending}
            className="interactive inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            title="Add to Rental backlog in Command Center"
          >
            <span className="size-1.5 rounded-full bg-sky-500" aria-hidden />
            Rental
          </button>
        )}
      </div>

      {showModal && (
        <DispatchModal
          vehicleNumber={vehicleNumber}
          onClose={() => setShowModal(false)}
          onSelect={(urgency) => {
            setShowModal(false);
            detailingMutation.mutate(urgency);
          }}
        />
      )}

      {showRecoveryTypeModal && (
        <RecoveryTypeModal
          vehicleNumber={vehicleNumber}
          onClose={() => setShowRecoveryTypeModal(false)}
          onSelect={(incidentType) => {
            setShowRecoveryTypeModal(false);
            breakdownMutation.mutate(incidentType);
          }}
        />
      )}
    </>
  );
}
