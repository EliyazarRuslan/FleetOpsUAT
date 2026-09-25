'use client';

import StatusMenu from '@/components/ui/StatusMenu';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { todaySg, sgMinutesOfDay } from '@/lib/sgTime';
import DispatchModal from './DispatchModal';
import RecoveryTypeModal from './RecoveryTypeModal';
import VehicleReturnModal from './VehicleReturnModal';
import RentalAssignModal from './RentalAssignModal';
import AssignRegisterModal from './AssignRegisterModal';
import { buildAssignRequest, registerLabel, type AssignRegisterInput } from './assignRegister';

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

/** Which transient modal is open (only ever one at a time). */
type ActiveModal = null | 'detailing' | 'recovery' | 'return' | 'rental' | 'register';

/** Stop a row-level click/keypress from bubbling to the table row handler. */
function stopBubble(e: React.MouseEvent | React.KeyboardEvent): void {
  e.stopPropagation();
}

/**
 * Pick detailing time slot based on wall-clock time. Server-side auto-bumps to
 * WAITLIST when slot is full, so client only needs the most-appropriate window.
 */
function pickUrgentSlot(now: Date = new Date()): string {
  const mins = sgMinutesOfDay(now);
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
  const [active, setActive] = useState<ActiveModal>(null);
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('fleet-listing');

  const close = () => setActive(null);

  // Non-recovery → POST /api/detailing
  const detailingMutation = useMutation({
    mutationFn: async (urgency: 'URGENT' | 'NON_URGENT') => {
      const today = todaySg();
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
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to create detailing job');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to create detailing job');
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

  // Rental → POST /api/detailing with slot=RETURNS (backing slot for Rental UI).
  // Takes the customer the idle vehicle is being assigned to.
  const rentalMutation = useMutation({
    mutationFn: async (customer: string) => {
      const today = todaySg();
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: today,
          timeSlot: 'RETURNS',
          vehicleNumber,
          vehicleModel: vehicleModel || undefined,
          company: customer.trim() || undefined,
          jobPic: cceOwner || undefined,
          jobScope: 'Rental',
          status: 'PENDING',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to create rental job');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to create rental job');
      return json.data as { id: string };
    },
    onSuccess: (_data, customer) => {
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      toast.success(`${vehicleNumber} → Open Rental for ${customer.trim() || 'customer'} (Command Center)`);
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
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to create breakdown');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to create breakdown');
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

  // Vehicle Return → POST /api/fleet/vehicle-return. Sets customer → IDLE.
  const returnMutation = useMutation({
    mutationFn: async (date: string) => {
      const res = await fetch('/api/fleet/vehicle-return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicleNumber, returnDate: date }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to mark return');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to mark return');
      return json.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fleet-listing'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['movement-history'] });
      toast.success(`${vehicleNumber} returned → moved to IDLE`);
      close();
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  // Availability / Replacement → POST to the pool or availability register.
  // Register entry only: the vehicle master status is not touched.
  const registerMutation = useMutation({
    mutationFn: async (input: AssignRegisterInput) => {
      const { url, body } = buildAssignRequest({ vehicleNumber, vehicleModel, customerName }, input);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !(json as { success?: boolean }).success) {
        throw new Error((json as { error?: string }).error || 'Failed to assign vehicle');
      }
      return input.target;
    },
    onSuccess: (target) => {
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      queryClient.invalidateQueries({ queryKey: ['pool-categories'] });
      toast.success(`${vehicleNumber} → ${registerLabel(target)}`);
      close();
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const pending = detailingMutation.isPending || breakdownMutation.isPending || rentalMutation.isPending || returnMutation.isPending || registerMutation.isPending;
  const canReturn = canDo('vehicle-return');

  const initialRentalCustomer =
    customerName && customerName.toUpperCase() !== 'IDLE' ? customerName : '';

  return (
    <>
      <div
        className="flex items-center gap-1.5"
        onClick={stopBubble}
        onKeyDown={stopBubble}
        role="presentation"
      >
        {mode === 'fleet' && (
          <>
            <StatusMenu
              value=""
              ariaLabel={`Dispatch ${vehicleNumber}`}
              disabled={pending}
              trigger={<span className="inline-flex min-h-9 items-center rounded-md border border-[var(--color-warm-border)] bg-[var(--color-primary-50)] px-2.5 text-xs font-semibold text-charcoal">Dispatch</span>}
              options={[
                { value: 'recovery', label: 'Recovery' },
                { value: 'detailing', label: 'Non-Recovery' },
                { value: 'register', label: 'Availability / Replacement' },
              ]}
              onSelect={(value) => {
                if (!pending && (value === 'recovery' || value === 'detailing' || value === 'register')) setActive(value);
              }}
            />
            <button
              type="button"
              onClick={(e) => {
                stopBubble(e);
                if (!pending) setActive('return');
              }}
              disabled={pending || !canReturn}
              className="interactive inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-neutral-600 hover:bg-[var(--color-muted-bg)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
              title={canReturn ? 'Mark vehicle returned → customer set to IDLE' : 'Not permitted for your role'}
            >
              Vehicle Return
            </button>
          </>
        )}
        {mode === 'idle' && (
          <button
            type="button"
            onClick={(e) => {
              stopBubble(e);
              if (!pending) setActive('rental');
            }}
            disabled={pending}
            className="interactive inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            title="Assign to a customer → Open Rental in Command Center"
          >
            <span className="size-1.5 rounded-full bg-sky-500" aria-hidden />
            Open Rental
          </button>
        )}
        {mode === 'idle' && (
          <button
            type="button"
            onClick={(e) => {
              stopBubble(e);
              if (!pending) setActive('register');
            }}
            disabled={pending}
            className="interactive inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-neutral-600 hover:bg-[var(--color-muted-bg)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
            title="Add to a Vehicle Availability & Replacement register"
          >
            Availability / Replacement
          </button>
        )}
      </div>

      {active === 'detailing' && (
        <DispatchModal
          vehicleNumber={vehicleNumber}
          onClose={close}
          onSelect={(urgency) => {
            close();
            detailingMutation.mutate(urgency);
          }}
        />
      )}

      {active === 'recovery' && (
        <RecoveryTypeModal
          vehicleNumber={vehicleNumber}
          onClose={close}
          onSelect={(incidentType) => {
            close();
            breakdownMutation.mutate(incidentType);
          }}
        />
      )}

      {active === 'return' && (
        <VehicleReturnModal
          vehicleNumber={vehicleNumber}
          customerName={customerName}
          isPending={returnMutation.isPending}
          onConfirm={(date) => returnMutation.mutate(date)}
          onClose={close}
        />
      )}

      {active === 'register' && (
        <AssignRegisterModal
          vehicleNumber={vehicleNumber}
          isPending={registerMutation.isPending}
          onConfirm={(input) => registerMutation.mutate(input)}
          onClose={close}
        />
      )}

      {active === 'rental' && (
        <RentalAssignModal
          vehicleNumber={vehicleNumber}
          initialCustomer={initialRentalCustomer}
          isPending={rentalMutation.isPending}
          onConfirm={(customer) => {
            close();
            rentalMutation.mutate(customer);
          }}
          onClose={close}
        />
      )}
    </>
  );
}
