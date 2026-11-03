'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import type { RosterCrewMember } from '@/lib/breakdownRoster/types';
import { apiFetch, errorMessage, jsonInit } from '../_lib/api';
import { adjustmentFormError, parseSignedAmount, type AdjustmentForm } from '../_lib/payout.helpers';
import { QK_ADJUSTMENTS, QK_PAYOUT } from '../_lib/rosterTypes';
import { fmtMonth } from '@/lib/format/date';

interface Props {
  month: string;
  crew: readonly RosterCrewMember[];
  onClose: () => void;
}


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

  const dirty = Boolean(form.userId || form.amount.trim() || form.reason.trim());

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      title={`Add adjustment · ${fmtMonth(month)}`}
      description="Negative amounts deduct from the payout."
      footer={
        <ModalFooter
          primaryLabel="Add adjustment"
          onPrimary={() => create.mutate()}
          disabled={problem !== null}
          loading={create.isPending}
          hint={problem ? <p id="adj-problem" className="text-xs text-neutral-500" aria-live="polite">{problem}</p> : undefined}
          primaryDescribedBy={problem ? 'adj-problem' : undefined}
        />
      }
    >
      <div className="space-y-4">
        <Select
          id="adj-person"
          label="Person"
          required
          selectSize="md"
          value={form.userId}
          placeholder="Pick a person"
          options={crew.map((c) => ({ value: c.userId, label: c.name }))}
          onChange={(e) => patch({ userId: e.target.value })}
        />
        <Input
          id="adj-amount"
          label="Amount"
          unit="SGD"
          required
          type="number"
          step={0.01}
          inputMode="decimal"
          placeholder="e.g. -30.00"
          value={form.amount}
          onChange={(e) => patch({ amount: e.target.value })}
          className="tabular-nums"
        />
        <Textarea
          id="adj-reason"
          label="Reason"
          required
          rows={3}
          maxLength={300}
          placeholder="e.g. August payout under-counted 1 Sat duty"
          value={form.reason}
          onChange={(e) => patch({ reason: e.target.value })}
        />
      </div>
    </Modal>
  );
}
