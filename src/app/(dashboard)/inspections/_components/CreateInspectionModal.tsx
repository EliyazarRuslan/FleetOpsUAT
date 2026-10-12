'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';

interface CreateInspectionModalProps {
  onClose: () => void;
  onCreated: (id: number) => void;
}

const TYPE_OPTIONS = [
  { label: 'Pre-rental', value: 'pre_rental' },
  { label: 'Post-return', value: 'post_return' },
  { label: 'Ad hoc', value: 'ad_hoc' },
];

const EMPTY = { vehicle_regno: '', inspection_type: 'pre_rental', booking_id: '' };
const FORM_ID = 'create-inspection-form';
const HINT_ID = 'create-inspection-missing';

async function postInspection(form: typeof EMPTY): Promise<number> {
  const plate = form.vehicle_regno.trim();
  const body: Record<string, string> = { vehicle_assetnum: plate, vehicle_regno: plate, inspection_type: form.inspection_type };
  if (form.booking_id.trim()) body.booking_id = form.booking_id.trim();
  const res = await fetch('/api/inspections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || 'Failed to create inspection');
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: { id: number }; error?: string } | null;
  if (!json?.success || !json.data) throw new Error(json?.error || 'Failed to create inspection');
  return json.data.id;
}

/** "New inspection": plate, type and an optional booking, then opens the inspection. */
export default function CreateInspectionModal({ onClose, onCreated }: CreateInspectionModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const dirty = form.vehicle_regno !== '' || form.booking_id !== '' || form.inspection_type !== EMPTY.inspection_type;
  const missing = missingFields([{ label: 'Vehicle', value: form.vehicle_regno }]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length) return;
    setSubmitting(true);
    setError('');
    try {
      onCreated(await postInspection(form));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="New inspection"
      size="md"
      dirty={dirty && !submitting}
      footer={
        <ModalFooter
          primaryLabel="Create inspection"
          form={FORM_ID}
          loading={submitting}
          disabled={missing.length > 0}
          primaryDescribedBy={HINT_ID}
          hint={<SubmitHint id={HINT_ID} missing={missing} />}
        />
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-5">
        {error && <ErrorInlineAlert message={error} />}

        <LookupCombobox
          kind="plate"
          id="inspection-plate"
          label="Vehicle"
          required
          value={form.vehicle_regno}
          onChange={(v) => setForm((prev) => ({ ...prev, vehicle_regno: v }))}
          allowFreeText
          placeholder="e.g. SBA1234A"
        />

        <Select
          label="Inspection type"
          required
          value={form.inspection_type}
          onChange={(e) => setForm((prev) => ({ ...prev, inspection_type: e.target.value }))}
          options={TYPE_OPTIONS}
        />

        <Input
          label="Booking ID"
          value={form.booking_id}
          onChange={(e) => setForm((prev) => ({ ...prev, booking_id: e.target.value }))}
          placeholder="Optional"
          hint="Leave empty for a standalone inspection"
        />
      </form>
    </Modal>
  );
}
