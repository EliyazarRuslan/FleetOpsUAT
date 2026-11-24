'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

interface VoidVoucherProps {
  voucherId: number;
  voucherNo: string;
  /** Runs first, so an edit still waiting to save is not sent after the void. */
  beforeVoid: () => Promise<unknown>;
  /** The voucher is void on the server. */
  onVoided: () => void;
}

const OFFLINE_MESSAGE = 'Connect to void this form.';
const GENERIC_MESSAGE = 'Could not void this form. Try again.';

function failureMessage(err: unknown): string {
  if (isOfflineError(err)) return OFFLINE_MESSAGE;
  if (err instanceof MobileApiError && err.message) return err.message;
  console.error('[voucher-forms] void failed', err);
  return GENERIC_MESSAGE;
}

/**
 * "Void this form" for a voucher started by mistake — the wrong form or the
 * wrong job. Offered only while nothing on it is signed; asks for a reason,
 * then the voucher is void for good and the job can start the right form.
 */
export default function VoidVoucher({ voucherId, voucherNo, beforeVoid, onVoided }: VoidVoucherProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    if (busy) return;
    setOpen(false);
    setError('');
  };

  async function confirm(reason: string) {
    setBusy(true);
    setError('');
    try {
      await beforeVoid();
      await mobileApi.post<VehicleVoucherForm>(`/api/mobile/voucher-forms/${voucherId}/void`, { reason });
      // The list, this voucher and the job's own voucher lookup all showed the draft.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mobile-voucher-forms'] }),
        queryClient.invalidateQueries({ queryKey: ['mobile-voucher-form', String(voucherId)] }),
        queryClient.invalidateQueries({ queryKey: ['mobile-job-voucher'] }),
      ]);
      setOpen(false);
      onVoided();
    } catch (err) {
      setError(failureMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Void this form" className="flex flex-col items-start gap-1 border-t border-[var(--color-warm-border)] px-1 pt-4">
      <p className="m-0 text-mobile-support text-neutral-600">Started the wrong form? Nothing is signed yet, so it can still be voided.</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="interactive -ml-3 min-h-11 rounded-md px-3 text-mobile-support font-semibold text-[var(--color-danger)] underline underline-offset-2"
      >
        Void this form
      </button>
      <ReasonDialog
        key={String(open)}
        isOpen={open}
        title={`Void ${voucherNo}?`}
        confirmLabel="Void form"
        requireReason
        placeholder="Why is it void? e.g. wrong form, wrong job"
        submitting={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={close}
      />
    </section>
  );
}
