'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import type { RosterCrewMember } from '@/lib/breakdownRoster/types';
import { apiFetch, errorMessage, jsonInit } from '../_lib/api';
import { adjustmentFormError, parseSignedAmount, type AdjustmentForm } from '../_lib/payout.helpers';
import { QK_ADJUSTMENTS, QK_PAYOUT } from '../_lib/rosterTypes';
import { fmtMonthLabel } from '../_lib/rosterUrl';

interface Props {
  month: string;
  crew: readonly RosterCrewMember[];
  onClose: () => void;
}

const INPUT =
  'mt-1 h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

/** One signed adjustment for a person in this payout month, with a reason (the workbook's hidden cells made explicit). */
export default function AdjustmentDialog({ month, crew, onClose }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<AdjustmentForm>({ userId: '', amount: '', reason: '' });
  const patch = (p: Partial<AdjustmentForm>) => setForm((f) => ({ ...f, ...p }));
  const problem = adjustmentFormError(form);

  const create = useMutation({
    mutationFn: () =>
      apiFetch('/api/breakdown-roster/adjustments', jsonInit('POST', {
        periodMonth: month,
        userId: form.userId,
        amount: parseSignedAmount(form.amount),
        reason: form.reason.trim(),
      })),
    onSuccess: () => {
      toast.success('Adjustment added');
      queryClient.invalidateQueries({ queryKey: [QK_ADJUSTMENTS, month] });
      queryClient.invalidateQueries({ queryKey: [QK_PAYOUT, month] });
      onClose();
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Could not add adjustment')),
  });

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabelledBy="adj-title"
      blockBackdropClose
      header={
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">{fmtMonthLabel(month)}</p>
          <h3 id="adj-title" className="text-sm font-semibold text-charcoal">Add adjustment</h3>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">{problem ?? 'Negative amounts deduct from the payout.'}</p>
          <div className="flex gap-2">
            <Button variant="command" size="sm" onClick={onClose} disabled={create.isPending}>Cancel</Button>
            <Button size="sm" onClick={() => create.mutate()} disabled={problem !== null} loading={create.isPending}>Add</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-5">
        <Select
          id="adj-person"
          label="Person"
          selectSize="md"
          value={form.userId}
          options={[{ value: '', label: '— pick —' }, ...crew.map((c) => ({ value: c.userId, label: c.name }))]}
          onChange={(e) => patch({ userId: e.target.value })}
        />
        <div>
          <label htmlFor="adj-amount" className="label-th">Amount (SGD, signed)</label>
          <input
            id="adj-amount"
            type="number"
            step={0.01}
            inputMode="decimal"
            placeholder="e.g. -30.00"
            value={form.amount}
            onChange={(e) => patch({ amount: e.target.value })}
            className={`${INPUT} tabular-nums`}
          />
        </div>
        <div>
          <label htmlFor="adj-reason" className="label-th">Reason</label>
          <textarea
            id="adj-reason"
            rows={3}
            maxLength={300}
            placeholder="e.g. August payout under-counted 1 Sat duty"
            value={form.reason}
            onChange={(e) => patch({ reason: e.target.value })}
            className={`${INPUT} h-auto py-2`}
          />
        </div>
      </div>
    </Dialog>
  );
}
