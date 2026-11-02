'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/utils';
import type { FollowUp, Reason } from './types';

interface EditFollowUpModalProps {
  followUp: FollowUp;
  onClose: () => void;
  onSaved: () => void;
}

const REASON_OPTIONS: { label: string; value: Reason }[] = [
  { label: 'Return Vehicle', value: 'RETURN_VEHICLE' },
  { label: 'Claim Bill', value: 'CLAIM_BILL' },
  { label: 'Voucher Send', value: 'VOUCHER_SEND' },
  { label: 'Quote Chase', value: 'QUOTE_CHASE' },
  { label: 'General', value: 'GENERAL' },
];

/** Convert ISO string to value compatible with <input type="datetime-local"> */
function toLocalDatetime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function EditFollowUpModal({ followUp, onClose, onSaved }: EditFollowUpModalProps) {
  const isOpen = followUp != null;
  const readOnly = followUp.status !== 'OPEN';

  // Form fields are seeded once from `followUp`. The parent (cce-followups
  // page) renders this modal with `key={editTarget.id}`, so it fully remounts
  // when a different follow-up is opened — fresh state without an effect that
  // syncs state from the `followUp` prop.
  const [reason, setReason] = useState<Reason>(() => followUp.reason);
  const [dueAt, setDueAt] = useState<string>(() => toLocalDatetime(followUp.due_at));
  const [notes, setNotes] = useState<string>(() => followUp.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const iso = dueAt ? new Date(dueAt).toISOString() : null;
      if (!iso) {
        setFormError('Due date is required.');
        setSubmitting(false);
        return;
      }
      const payload: Record<string, unknown> = {
        reason,
        dueAt: iso,
        notes: notes.trim() ? notes.trim() : null,
      };
      const res = await fetch(`/api/cce-followups/${followUp.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Failed to update (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const msg = json?.error ?? `Failed to update (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        setSubmitting(false);
        return;
      }
      toast.success('Follow-up updated');
      onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={isOpen} onClose={onClose} title={readOnly ? 'Follow-up details' : 'Edit Follow-up'} size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <StatusBadge status={followUp.status} size="sm" />
          <span>Created {formatDate(followUp.created_at)}</span>
        </div>

        <Select
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value as Reason)}
          disabled={readOnly}
          options={REASON_OPTIONS}
        />
        <Input
          label="Due At"
          type="datetime-local"
          required
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
          readOnly={readOnly}
        />
        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          readOnly={readOnly}
          placeholder="Additional context"
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-neutral-500 border-t border-neutral-100 pt-3">
          <div>
            <p className="label-th">Job</p>
            <p className="font-mono text-neutral-700">{followUp.job_id || '—'}</p>
          </div>
          <div>
            <p className="label-th">Breakdown</p>
            <p className="font-mono text-neutral-700">{followUp.breakdown_id || '—'}</p>
          </div>
          <div>
            <p className="label-th">Customer</p>
            <p className="font-mono text-neutral-700">{followUp.customer_code || '—'}</p>
          </div>
        </div>

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {!readOnly && (
            <Button type="submit" loading={submitting}>
              {submitting ? 'Saving...' : 'Save Changes'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
