'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

interface IssueVoucherSheetProps {
  isOpen: boolean;
  onClose: () => void;
  recoveryId: string;
  /** Display label: vehicle plate / number. */
  vehicleLabel: string;
  /** Display label: customer name (may be empty). */
  customerLabel: string;
  /** Called after a successful issue so the parent can invalidate the detail query. */
  onSuccess: () => void;
}

/**
 * Bottom-sheet for issuing a recovery voucher.
 *
 * Mirrors the native Android IssueRecoveryVoucherSheet.kt:
 *  - Amount (SGD, number input, optional — server defaults apply when blank).
 *  - Valid Until (date input, optional, ISO YYYY-MM-DD rendered as a
 *    datetime string by the schema which uses z.string().datetime()).
 *  - Notes (textarea, optional).
 *
 * POST /api/mobile/recoveries/{id}/issue-voucher
 *   body: { amount?, validUntil?, notes? }
 *
 * Amount is parsed via Number() — non-numeric input sends undefined.
 * Valid Until converts the YYYY-MM-DD date picker value to a full ISO string
 * (midnight UTC) to satisfy the server-side z.string().datetime() schema.
 */
export default function IssueVoucherSheet({
  isOpen,
  onClose,
  recoveryId,
  vehicleLabel,
  customerLabel,
  onSuccess,
}: IssueVoucherSheetProps) {
  const [amount, setAmount] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess fires the onSuccess prop; the parent recovery page invalidates ['mobile-recovery', id] in that callback
  const { mutate: issue, isPending } = useMutation({
    mutationFn: () => {
      const parsedAmount = amount.trim() ? Number(amount.trim()) || undefined : undefined;
      // The API schema uses z.string().datetime() — the native date input gives
      // YYYY-MM-DD so we append T00:00:00.000Z to form a valid ISO datetime.
      const parsedValidUntil = validUntil
        ? `${validUntil}T00:00:00.000Z`
        : undefined;

      return mobileApi.post<unknown>(
        `/api/mobile/recoveries/${recoveryId}/issue-voucher`,
        {
          amount: parsedAmount,
          validUntil: parsedValidUntil,
          notes: notes.trim() || undefined,
        },
      );
    },
    onSuccess: () => {
      onSuccess();
      handleClose();
    },
    onError: (err) => {
      setServerError(
        err instanceof MobileApiError ? err.message : 'Failed to issue voucher',
      );
    },
  });

  function handleClose() {
    setAmount('');
    setValidUntil('');
    setNotes('');
    setServerError(null);
    onClose();
  }

  const subtitle =
    [vehicleLabel, customerLabel].filter(Boolean).join(' · ') || undefined;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      variant="sheet-bottom"
      ariaLabel="Issue Recovery Voucher"
      blockBackdropClose={isPending}
      header={
        <div>
          <p className="text-base font-semibold text-neutral-900">Issue Recovery Voucher</p>
          {subtitle && (
            <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>
          )}
        </div>
      }
      footer={
        <div className="flex gap-3">
          <Button
            variant="command"
            size="md"
            className="flex-1"
            onClick={handleClose}
            disabled={isPending}
            type="button"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            className="flex-1"
            onClick={() => { setServerError(null); issue(); }}
            disabled={isPending}
            loading={isPending}
            type="button"
          >
            {isPending ? 'Issuing…' : 'Issue Voucher'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-6 py-4">
        {serverError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {serverError}
          </div>
        )}

        <Input
          label="Amount (SGD, optional)"
          type="number"
          min="0"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="e.g. 150.00"
          hint="Leave blank to let the server set the default amount."
          inputMode="decimal"
        />

        <Input
          label="Valid Until (optional)"
          type="date"
          value={validUntil}
          onChange={(e) => setValidUntil(e.target.value)}
          hint="Date the voucher expires."
        />

        <Textarea
          label="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="Additional context for this voucher…"
        />
      </div>
    </Dialog>
  );
}
