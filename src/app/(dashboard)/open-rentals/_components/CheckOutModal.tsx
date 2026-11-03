'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { toast } from '@/components/ui/Toast';
import AccidentHoldAlert from '@/components/accidents/hold/AccidentHoldAlert';
import AccidentHoldDialog from '@/components/accidents/hold/AccidentHoldDialog';
import { useAccidentHold } from '@/components/accidents/hold/useAccidentHold';
import { useHoldOverride } from '@/components/accidents/hold/useHoldOverride';
import { holdOverrideFields, throwIfHoldConflict } from '@/lib/accidents/holdClient';
import RentalEventForm from './RentalEventForm';
import { useRentalEventForm } from './rentalEventForm.shared';
import { buildRentalPayload, isRentalFormDirty } from './rentalEventForm.shared';

interface CheckOutResponse {
  success: boolean;
  data?: { eventId: string; voucherRef?: string };
  error?: string;
}

interface CheckOutModalProps {
  open: boolean;
  vehicleNumber: string | null;
  bookingId?: string | null;
  jobTitle?: string;
  onClose: () => void;
  /** Query keys to invalidate on success (e.g. ['open-rentals']). */
  invalidateKeys?: readonly string[][];
  /** Access Control v2 field gate, forwarded to RentalEventForm. Defaults to allow. */
  canEdit?: (field: string) => boolean;
  /** Access Control v2 gate for the 'check-out' action. Defaults to allow. */
  canConfirm?: boolean;
}

/**
 * Captures check-out condition for an open rental and POSTs to
 * /api/rentals/check-out. Reuses the shared RentalEventForm.
 */
export default function CheckOutModal({
  open,
  vehicleNumber,
  bookingId,
  jobTitle,
  onClose,
  invalidateKeys = [['open-rentals']],
  canEdit,
  canConfirm = true,
}: CheckOutModalProps) {
  const queryClient = useQueryClient();
  const { value, setValue, reset } = useRentalEventForm();
  const accidentHold = useAccidentHold(open ? vehicleNumber : null);
  const holdFlow = useHoldOverride();

  // Reset on every close path (Cancel, X, Escape, success) — no effect needed.
  const close = () => {
    reset();
    onClose();
  };

  const mutation = useMutation({
    mutationFn: async (overrideReason?: string): Promise<CheckOutResponse> => {
      if (!vehicleNumber) throw new Error('No vehicle selected');
      const payload = buildRentalPayload(vehicleNumber, value, bookingId ?? undefined);
      const res = await fetch('/api/rentals/check-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...holdOverrideFields(overrideReason) }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throwIfHoldConflict(res, j);
        throw new Error((j as { error?: string }).error || 'Check-out failed');
      }
      const json = (await res.json()) as CheckOutResponse;
      if (!json.success) throw new Error(json.error || 'Check-out failed');
      return json;
    },
    onSuccess: (json) => {
      const voucherRef = json.data?.voucherRef;
      toast.success(voucherRef ? `Checked out — voucher ${voucherRef} issued` : 'Vehicle checked out');
      for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
      close();
    },
    onError: (err: unknown) => {
      if (holdFlow.catchHold(err, (reason) => mutation.mutate(reason))) return;
      toast.error(err instanceof Error ? err.message : 'Check-out failed');
    },
  });

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        size="lg"
        dirty={isRentalFormDirty(value) && !mutation.isPending}
        title={modalTitle('Check out vehicle', vehicleNumber)}
        description={jobTitle}
        footer={
          <ModalFooter
            primaryLabel="Confirm check out"
            onPrimary={() => mutation.mutate(undefined)}
            loading={mutation.isPending}
            disabled={!vehicleNumber || !canConfirm}
            primaryTitle={canConfirm ? undefined : 'Not permitted for your role'}
          />
        }
      >
        <AccidentHoldAlert hold={accidentHold} className="mb-4" />
        <RentalEventForm value={value} onChange={setValue} disabled={mutation.isPending} canEdit={canEdit} />
      </Modal>
      <AccidentHoldDialog state={holdFlow.dialog} loading={mutation.isPending} />
    </>
  );
}
