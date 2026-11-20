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
import PreOpenAlert from '@/components/preopen/PreOpenAlert';
import PreOpenDialog from '@/components/preopen/PreOpenDialog';
import { usePreOpenOverride } from '@/components/preopen/usePreOpenOverride';
import { usePreOpenStatus } from '@/components/preopen/usePreOpenStatus';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { preopenHeadline, type PreopenState } from '@/lib/preopen/guard';
import { preOpenOverrideFields, throwIfPreOpenRequired } from '@/lib/preopen/holdClient';
import RentalEventForm from './RentalEventForm';
import { useRentalEventForm } from './rentalEventForm.shared';
import { buildRentalPayload, isRentalFormDirty } from './rentalEventForm.shared';

interface CheckOutResponse {
  success: boolean;
  data?: { eventId: string; voucherRef?: string };
  error?: string;
  /** Pre-open warn mode: the handover went out without a QC sign-off. */
  preOpenWarning?: PreopenState;
}

/** Override reasons gathered from the accident-hold and pre-open dialogs. */
interface OverrideReasons {
  accidentReason?: string;
  preOpenReason?: string;
}

/** Pre-open job key: sent only while the pre-open flag is on, so flag-off bodies are unchanged. */
function preOpenJobField(jobId: string | null | undefined): { preOpenJobId?: string } {
  return jobId && preopenQcEnabledInBrowserBundle() ? { preOpenJobId: jobId } : {};
}

interface CheckOutModalProps {
  open: boolean;
  vehicleNumber: string | null;
  bookingId?: string | null;
  /** Open Rentals job id: keys the pre-open consumption to this job (sent only with the flag on). */
  preOpenJobId?: string | null;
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
  preOpenJobId,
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
  const preOpen = usePreOpenStatus(open ? vehicleNumber : null, preOpenJobId ?? null);
  const preOpenFlow = usePreOpenOverride();

  // Reset on every close path (Cancel, X, Escape, success) — no effect needed.
  const close = () => {
    reset();
    onClose();
  };

  const mutation = useMutation({
    mutationFn: async (reasons: OverrideReasons): Promise<CheckOutResponse> => {
      if (!vehicleNumber) throw new Error('No vehicle selected');
      const payload = buildRentalPayload(vehicleNumber, value, bookingId ?? undefined);
      const res = await fetch('/api/rentals/check-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          ...holdOverrideFields(reasons.accidentReason),
          ...preOpenOverrideFields(reasons.preOpenReason),
          ...preOpenJobField(preOpenJobId),
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throwIfHoldConflict(res, j);
        throwIfPreOpenRequired(res, j);
        throw new Error((j as { error?: string }).error || 'Check-out failed');
      }
      const json = (await res.json()) as CheckOutResponse;
      if (!json.success) throw new Error(json.error || 'Check-out failed');
      return json;
    },
    onSuccess: (json) => {
      const voucherRef = json.data?.voucherRef;
      toast.success(voucherRef ? `Checked out — voucher ${voucherRef} issued` : 'Vehicle checked out');
      if (json.preOpenWarning) toast.warning(`${preopenHeadline(json.preOpenWarning)}. Handed over without QC sign-off.`);
      for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
      close();
    },
    onError: (err: unknown, reasons) => {
      if (holdFlow.catchHold(err, (reason) => mutation.mutate({ ...reasons, accidentReason: reason }))) return;
      if (preOpenFlow.catchPreOpen(err, (reason) => mutation.mutate({ ...reasons, preOpenReason: reason }))) return;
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
            onPrimary={() => mutation.mutate({})}
            loading={mutation.isPending}
            disabled={!vehicleNumber || !canConfirm}
            primaryTitle={canConfirm ? undefined : 'Not permitted for your role'}
          />
        }
      >
        <AccidentHoldAlert hold={accidentHold} className="mb-4" />
        <PreOpenAlert state={preOpen} className="mb-4" />
        <RentalEventForm value={value} onChange={setValue} disabled={mutation.isPending} canEdit={canEdit} />
      </Modal>
      <AccidentHoldDialog state={holdFlow.dialog} loading={mutation.isPending} />
      <PreOpenDialog state={preOpenFlow.dialog} loading={mutation.isPending} />
    </>
  );
}
