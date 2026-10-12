'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import StatusBadge from '@/components/ui/StatusBadge';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { DateTimeField } from '@/components/ui/form/DateField';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { toast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format/date';
import { REASON_OPTIONS, sendFollowUp, toIsoFromLocal, toLocalDatetime } from './followUpForm';
import type { FollowUp, Reason } from './types';

interface EditFollowUpModalProps {
  followUp: FollowUp;
  onClose: () => void;
  onSaved: () => void;
}

const FORM_ID = 'edit-follow-up-form';
const HINT_ID = 'edit-follow-up-missing';

function References({ followUp }: { followUp: FollowUp }) {
  const items = [
    ['Job', followUp.job_id],
    ['Breakdown', followUp.breakdown_id],
    ['Customer', followUp.customer_code],
  ] as const;
  return (
    <dl className="grid grid-cols-1 gap-3 border-t border-neutral-100 pt-3 text-xs text-neutral-500 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="label-th">{label}</dt>
          <dd className="tabular-nums text-neutral-700">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function EditFollowUpModal({ followUp, onClose, onSaved }: EditFollowUpModalProps) {
  const readOnly = followUp.status !== 'OPEN';
  // Seeded once; the page remounts this modal with `key={followUp.id}`.
  const initialDue = toLocalDatetime(followUp.due_at);
  const [reason, setReason] = useState<Reason>(followUp.reason);
  const [dueAt, setDueAt] = useState<string>(initialDue);
  const [notes, setNotes] = useState<string>(followUp.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const dirty = !readOnly && (reason !== followUp.reason || dueAt !== initialDue || notes !== (followUp.notes ?? ''));
  const missing = missingFields([{ label: 'Due', ok: toIsoFromLocal(dueAt) !== null }]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly || missing.length) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = { reason, dueAt: toIsoFromLocal(dueAt), notes: notes.trim() || null };
      await sendFollowUp(`/api/cce-followups/${followUp.id}`, 'PATCH', payload, 'Failed to update');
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

  const footer = readOnly ? undefined : (
    <ModalFooter
      primaryLabel="Save changes"
      form={FORM_ID}
      loading={submitting}
      disabled={!dirty || missing.length > 0}
      primaryDescribedBy={HINT_ID}
      hint={<SubmitHint id={HINT_ID} missing={missing} />}
    />
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={readOnly ? 'Follow-up details' : 'Edit follow-up'}
      description={followUp.customer_code ?? undefined}
      size="md"
      dirty={dirty && !submitting}
      footer={footer}
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <StatusBadge status={followUp.status} size="sm" />
          <span>Created {fmtDate(followUp.created_at)}</span>
        </div>

        <Select
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value as Reason)}
          disabled={readOnly}
          options={REASON_OPTIONS}
        />
        <DateTimeField id="edit-follow-up-due" label="Due" required value={dueAt} onChange={setDueAt} readOnly={readOnly} />
        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          readOnly={readOnly}
          placeholder="Additional context"
        />

        <References followUp={followUp} />

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
