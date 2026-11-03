'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { toast } from '@/components/ui/Toast';
import RentalEventForm from './RentalEventForm';
import { useRentalEventForm } from './rentalEventForm.shared';
import { buildRentalPayload, isRentalFormDirty } from './rentalEventForm.shared';
import MovementHistory from './MovementHistory';

interface CheckInResponse {
  success: boolean;
  data?: { eventId: string; voucherRef?: string };
  error?: string;
}

interface CheckInModalProps {
  open: boolean;
  vehicleNumber: string | null;
  bookingId?: string | null;
  /** OPEN_RENTAL_HANDOFF job — completed on successful check-in. */
  openRentalJobId?: string | null;
  /** Move vehicle to IDLE Vehicles in fleet listing after check-in. */
  moveToIdle?: boolean;
  onClose: () => void;
  /** Query keys to invalidate on success. */
  invalidateKeys?: readonly string[][];
  /** Access Control v2 field gate, forwarded to RentalEventForm. Defaults to allow. */
  canEdit?: (field: string) => boolean;
  /** Access Control v2 gate for the 'check-in' action. Defaults to allow. */
  canConfirm?: boolean;
}

/**
 * Captures check-in (return) condition for a rental and POSTs to
 * /api/rentals/check-in. Reuses the shared RentalEventForm and shows the
 * vehicle's movement history inline.
 */
export default function CheckInModal({
  open,
  vehicleNumber,
  bookingId,
  openRentalJobId,
  moveToIdle = false,
  onClose,
  invalidateKeys = [['close-rentals']],
  canEdit,
  canConfirm = true,
}: CheckInModalProps) {
  const queryClient = useQueryClient();
  const { value, setValue, reset } = useRentalEventForm();

  // Reset on every close path (Cancel, X, Escape, success) — no effect needed.
  const close = () => {
    reset();
    onClose();
  };

  const mutation = useMutation({
    mutationFn: async (): Promise<CheckInResponse> => {
      if (!vehicleNumber) throw new Error('No vehicle selected');
      const payload = {
        ...buildRentalPayload(vehicleNumber, value, bookingId ?? undefined),
        ...(moveToIdle ? { moveToIdle: true } : {}),
        ...(openRentalJobId ? { openRentalJobId } : {}),
      };
      const res = await fetch('/api/rentals/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Check-in failed');
      }
      const json = (await res.json()) as CheckInResponse;
      if (!json.success) throw new Error(json.error || 'Check-in failed');
      return json;
    },
    onSuccess: (json) => {
      const voucherRef = json.data?.voucherRef;
      toast.success(
        moveToIdle
          ? (voucherRef ? `Rental closed — vehicle moved to IDLE (voucher ${voucherRef})` : 'Rental closed — vehicle moved to IDLE')
          : (voucherRef ? `Checked in — voucher ${voucherRef} issued` : 'Vehicle checked in'),
      );
      for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
      if (vehicleNumber) queryClient.invalidateQueries({ queryKey: ['rental-events', vehicleNumber] });
      close();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Check-in failed');
    },
  });

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      dirty={isRentalFormDirty(value) && !mutation.isPending}
      title={modalTitle(moveToIdle ? 'Close rental' : 'Check in vehicle', vehicleNumber)}
      description={moveToIdle ? 'Check the vehicle in and move it to idle vehicles.' : undefined}
      footer={
        <ModalFooter
          primaryLabel={moveToIdle ? 'Confirm close rental' : 'Confirm check in'}
          onPrimary={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={!vehicleNumber || !canConfirm}
          primaryTitle={canConfirm ? undefined : 'Not permitted for your role'}
        />
      }
    >
      <div className="space-y-6">
        <RentalEventForm value={value} onChange={setValue} disabled={mutation.isPending} canEdit={canEdit} />
        <section className="border-t border-neutral-100 pt-4">
          <h3 className="mb-2 text-sm font-semibold text-charcoal">Movement history</h3>
          <MovementHistory vehicleNumber={vehicleNumber} enabled={open} />
        </section>
      </div>
    </Modal>
  );
}
