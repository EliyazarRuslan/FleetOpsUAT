'use client';

import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import RentalEventForm from './RentalEventForm';
import { useRentalEventForm } from './rentalEventForm.shared';
import { buildRentalPayload } from './rentalEventForm.shared';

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

  // Reset the form whenever the modal closes.
  useEffect(() => {
    if (!open) reset();
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- intentionally keyed on `open`: reset is recreated each render (not memoized in useRentalEventForm), so adding it would re-run on every render; the effect only needs to fire when the modal transitions to closed
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset is stable enough; we intentionally key on open
  }, [open]);

  const mutation = useMutation({
    mutationFn: async (): Promise<CheckOutResponse> => {
      if (!vehicleNumber) throw new Error('No vehicle selected');
      const payload = buildRentalPayload(vehicleNumber, value, bookingId ?? undefined);
      const res = await fetch('/api/rentals/check-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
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
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Check-out failed');
    },
  });

  return (
    <Dialog
      isOpen={open}
      onClose={onClose}
      size="lg"
      blockBackdropClose
      ariaLabel="Check out vehicle"
      header={
        <div>
          <p className="text-base font-semibold text-charcoal">Check Out Vehicle</p>
          <p className="mt-0.5 text-xs text-neutral-500">
            {vehicleNumber ?? '—'}
            {jobTitle ? ` · ${jobTitle}` : ''}
          </p>
        </div>
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancel</Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={!vehicleNumber || !canConfirm}
            title={canConfirm ? undefined : 'Not permitted for your role'}
          >
            Confirm Check Out
          </Button>
        </div>
      }
    >
      <div className="px-6 py-5">
        <RentalEventForm value={value} onChange={setValue} disabled={mutation.isPending} canEdit={canEdit} />
      </div>
    </Dialog>
  );
}
