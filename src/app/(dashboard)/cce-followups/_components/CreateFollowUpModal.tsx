'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';

type Reason = 'RETURN_VEHICLE' | 'CLAIM_BILL' | 'VOUCHER_SEND' | 'QUOTE_CHASE' | 'GENERAL';

interface CreateFollowUpModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const REASON_OPTIONS: { label: string; value: Reason }[] = [
  { label: 'Return Vehicle', value: 'RETURN_VEHICLE' },
  { label: 'Claim Bill', value: 'CLAIM_BILL' },
  { label: 'Voucher Send', value: 'VOUCHER_SEND' },
  { label: 'Quote Chase', value: 'QUOTE_CHASE' },
  { label: 'General', value: 'GENERAL' },
];

function toIsoFromLocal(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export default function CreateFollowUpModal({ open, onClose, onCreated }: CreateFollowUpModalProps) {
  const [reason, setReason] = useState<Reason>('GENERAL');
  const [dueAt, setDueAt] = useState('');
  const [jobId, setJobId] = useState('');
  const [breakdownId, setBreakdownId] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setReason('GENERAL');
    setDueAt('');
    setJobId('');
    setBreakdownId('');
    setCustomerCode('');
    setNotes('');
    setFormError(null);
  }

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!jobId.trim() && !breakdownId.trim() && !customerCode.trim()) {
      setFormError('Provide at least one: Job ID, Breakdown ID, or Customer Code.');
      return;
    }
    const iso = toIsoFromLocal(dueAt);
    if (!iso) {
      setFormError('Due date is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { reason, dueAt: iso };
      if (jobId.trim()) payload.jobId = jobId.trim();
      if (breakdownId.trim()) payload.breakdownId = breakdownId.trim();
      if (customerCode.trim()) payload.customerCode = customerCode.trim();
      if (notes.trim()) payload.notes = notes.trim();

      const res = await fetch('/api/cce-followups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Failed to create follow-up (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const msg = json?.error ?? `Failed to create follow-up (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        setSubmitting(false);
        return;
      }
      toast.success('Follow-up created');
      reset();
      onCreated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create follow-up';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={handleClose} title="New Follow-up" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Select
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value as Reason)}
          options={REASON_OPTIONS}
        />
        <Input
          label="Due At"
          type="datetime-local"
          required
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
        />

        <div className="space-y-3 border-t border-neutral-100 pt-3">
          <p className="text-xs text-neutral-500">Provide at least one reference:</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Job ID"
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Breakdown ID"
              value={breakdownId}
              onChange={(e) => setBreakdownId(e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Customer Code"
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              placeholder="Optional"
            />
          </div>
        </div>

        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Additional context"
        />

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Creating...' : 'Create Follow-up'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
