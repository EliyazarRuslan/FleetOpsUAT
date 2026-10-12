'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { toast } from '@/components/ui/Toast';
import { postIntake } from './postIntake';
import { CHANNEL_OPTIONS, type Channel } from './types';

interface CreateIntakeModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

interface IntakeForm {
  channel: Channel;
  vehicleNumber: string;
  customerName: string;
  customerCode: string;
  customerPhone: string;
  summary: string;
}

const EMPTY: IntakeForm = { channel: 'CALL', vehicleNumber: '', customerName: '', customerCode: '', customerPhone: '', summary: '' };
const FORM_ID = 'create-intake-form';
const TEXT_KEYS = ['vehicleNumber', 'customerName', 'customerCode', 'customerPhone', 'summary'] as const;

function toPayload(form: IntakeForm): Record<string, unknown> {
  const payload: Record<string, unknown> = { channel: form.channel };
  for (const key of TEXT_KEYS) {
    const v = form[key].trim();
    if (v) payload[key] = v;
  }
  return payload;
}

async function fetchVehicleCustomer(plate: string): Promise<{ customer?: string; customerCode?: string } | null> {
  try {
    const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(plate)}`);
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return json?.success ? json.data : null;
  } catch (err) {
    // Lookup is best-effort autofill; manual entry still works.
    console.error('Vehicle lookup failed', err);
    return null;
  }
}

export default function CreateIntakeModal({ open, onClose, onCreated }: CreateIntakeModalProps) {
  const [form, setForm] = useState<IntakeForm>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof IntakeForm>(key: K, value: IntakeForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = TEXT_KEYS.some((k) => form[k].trim() !== '') || form.channel !== EMPTY.channel;
  const missing = missingFields([
    { label: 'Customer or plate', ok: Boolean(form.customerName.trim() || form.vehicleNumber.trim()) },
  ]);

  function handleClose() {
    if (submitting) return;
    setForm(EMPTY);
    setFormError(null);
    onClose();
  }

  async function pickPlate(plate: string) {
    set('vehicleNumber', plate);
    if (!plate.trim()) return;
    setLookingUp(true);
    const data = await fetchVehicleCustomer(plate.trim());
    setLookingUp(false);
    if (!data) return;
    setForm((f) => ({
      ...f,
      customerName: f.customerName || data.customer || '',
      customerCode: f.customerCode || data.customerCode || '',
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (missing.length) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await postIntake('/api/call-intakes', toPayload(form), 'Failed to create intake');
      toast.success('Intake recorded');
      setForm(EMPTY);
      onCreated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create intake';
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
      title="New intake"
      size="md"
      dirty={dirty && !submitting}
      footer={
        <ModalFooter
          primaryLabel="Record intake"
          form={FORM_ID}
          loading={submitting}
          disabled={missing.length > 0}
          primaryDescribedBy="create-intake-missing"
          hint={<SubmitHint id="create-intake-missing" missing={missing} />}
        />
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Channel"
            required
            value={form.channel}
            onChange={(e) => set('channel', e.target.value as Channel)}
            options={CHANNEL_OPTIONS}
          />
          <LookupCombobox
            kind="plate"
            id="intake-plate"
            label="Vehicle plate"
            value={form.vehicleNumber}
            onChange={(v) => void pickPlate(v)}
            allowFreeText
            placeholder="e.g. GBC1234A"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LookupCombobox
            kind="customer"
            id="intake-customer"
            label="Customer name"
            value={form.customerName}
            onChange={(v, opt) => setForm((f) => ({ ...f, customerName: v, customerCode: opt?.hint ?? f.customerCode }))}
            allowFreeText
            placeholder={lookingUp ? 'Looking up…' : 'Auto-fills from plate'}
          />
          <Input
            label="Customer code"
            value={form.customerCode}
            onChange={(e) => set('customerCode', e.target.value)}
            placeholder="Optional"
          />
        </div>

        <Input
          label="Customer phone"
          value={form.customerPhone}
          onChange={(e) => set('customerPhone', e.target.value)}
          placeholder="Optional"
        />

        <Textarea
          label="Notes"
          rows={3}
          value={form.summary}
          onChange={(e) => set('summary', e.target.value)}
          placeholder="What did the customer report?"
        />

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
