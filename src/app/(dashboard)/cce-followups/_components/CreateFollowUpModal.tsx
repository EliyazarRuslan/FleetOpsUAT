'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { DateTimeField } from '@/components/ui/form/DateField';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { toast } from '@/components/ui/Toast';
import CustomerCodeField from './CustomerCodeField';
import { REASON_OPTIONS, createPayload, missingReference, sendFollowUp, toIsoFromLocal, type CreateFollowUpForm } from './followUpForm';
import type { Reason } from './types';

interface CreateFollowUpModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const EMPTY: CreateFollowUpForm = { reason: 'GENERAL', dueAt: '', jobId: '', breakdownId: '', customerCode: '', notes: '' };
const FORM_ID = 'create-follow-up-form';
const HINT_ID = 'create-follow-up-missing';

export default function CreateFollowUpModal({ open, onClose, onCreated }: CreateFollowUpModalProps) {
  const [form, setForm] = useState<CreateFollowUpForm>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof CreateFollowUpForm>(key: K, value: CreateFollowUpForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = (Object.keys(EMPTY) as (keyof CreateFollowUpForm)[]).some((k) => form[k] !== EMPTY[k]);
  const missing = missingFields([
    { label: 'Due', ok: toIsoFromLocal(form.dueAt) !== null },
    { label: 'Job, breakdown or customer', ok: !missingReference(form) },
  ]);

  function handleClose() {
    if (submitting) return;
    setForm(EMPTY);
    setFormError(null);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (missing.length) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await sendFollowUp('/api/cce-followups', 'POST', createPayload(form), 'Failed to create follow-up');
      toast.success('Follow-up created');
      setForm(EMPTY);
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
    <Modal
      open={open}
      onClose={handleClose}
      title="New follow-up"
      size="md"
      dirty={dirty && !submitting}
      footer={
        <ModalFooter
          primaryLabel="Create follow-up"
          form={FORM_ID}
          loading={submitting}
          disabled={missing.length > 0}
          primaryDescribedBy={HINT_ID}
          hint={<SubmitHint id={HINT_ID} missing={missing} />}
        />
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <Select
          label="Reason"
          required
          value={form.reason}
          onChange={(e) => set('reason', e.target.value as Reason)}
          options={REASON_OPTIONS}
        />
        <DateTimeField id="follow-up-due" label="Due" required value={form.dueAt} onChange={(v) => set('dueAt', v)} />

        <fieldset className="space-y-3 border-t border-neutral-100 pt-3">
          <legend className="text-xs text-neutral-500">Link at least one: job, breakdown or customer</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input label="Job ID" value={form.jobId} onChange={(e) => set('jobId', e.target.value)} placeholder="Optional" />
            <Input label="Breakdown ID" value={form.breakdownId} onChange={(e) => set('breakdownId', e.target.value)} placeholder="Optional" />
            <CustomerCodeField id="follow-up-customer" value={form.customerCode} onChange={(v) => set('customerCode', v)} />
          </div>
        </fieldset>

        <Textarea label="Notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Additional context" />

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
