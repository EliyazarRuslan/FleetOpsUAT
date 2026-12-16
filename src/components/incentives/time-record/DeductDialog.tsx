'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { toast } from '@/components/ui/Toast';
import { fmtMoney } from '@/lib/format/number';
import {
  deductionTargetRef,
  lineLabel,
  lineRemaining,
  validateDeduction,
} from './ledger.helpers';
import { putAdjustment, type LedgerLine } from './types';

const FIELD = 'w-full rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2 text-sm focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
const LABEL = 'mb-1 block text-xs font-medium text-neutral-600';

/**
 * "Deduct" on one receipt line → amount + reason → PUT kind 'deduction'.
 * The deduction is pinned to the line (job report / Daily WD / Saturday /
 * roster duty) so the day's net, the month totals, the AUTO cells and the
 * Excel statement all agree on where the money went.
 */
export default function DeductDialog({
  line,
  email,
  date,
  onClose,
}: {
  line: LedgerLine;
  email: string;
  date: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const remaining = lineRemaining(line);
  const error = validateDeduction(amount, remarks, remaining);

  const mutation = useMutation({
    mutationFn: () =>
      putAdjustment({
        kind: 'deduction',
        email,
        date,
        targetKind: line.kind,
        targetRef: deductionTargetRef(line),
        amount: Number(amount),
        remarks: remarks.trim(),
      }),
    onSuccess: () => {
      toast.success('Deduction recorded');
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const submit = () => {
    if (!error) mutation.mutate();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') submit();
  };

  const showError = amount !== '' || remarks !== '';

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Deduct from line"
      description={lineLabel(line)}
      dirty={showError}
      footer={
        <ModalFooter
          primaryLabel={amount && !error ? `Deduct ${fmtMoney(Number(amount))}` : 'Deduct'}
          primaryVariant="danger"
          onPrimary={submit}
          disabled={!!error}
          loading={mutation.isPending}
        />
      }
    >
      <div className="space-y-4">
        <dl className="flex items-baseline justify-between rounded-lg bg-[var(--color-cream)]/70 px-3 py-2 text-xs">
          <dt className="text-neutral-500">Line amount · left to deduct</dt>
          <dd className="font-semibold text-ink tabular-nums">
            {fmtMoney(line.amount)} · <span className="text-[var(--status-success-fg)]">{fmtMoney(remaining)}</span>
          </dd>
        </dl>
        <label className="block">
          <span className={LABEL}>Amount (SGD)</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            max={remaining}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={onKeyDown}
            className={`${FIELD} tabular-nums`}
            placeholder="0.00"
            required
          />
        </label>
        <label className="block">
          <span className={LABEL}>Reason (shown on the receipt and the statement)</span>
          <input
            type="text"
            maxLength={500}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            onKeyDown={onKeyDown}
            className={FIELD}
            placeholder="e.g. job disputed / claim keyed twice / no-show"
            required
          />
        </label>
        <p className="min-h-4 text-xs text-[var(--status-danger-fg)]" aria-live="polite">
          {showError ? error ?? '' : ''}
        </p>
      </div>
    </Modal>
  );
}
