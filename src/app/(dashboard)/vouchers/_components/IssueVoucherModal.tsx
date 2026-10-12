'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField } from '@/components/ui/form/DateField';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { EMPTY_VOUCHER, isVoucherDirty, voucherPayload, type VoucherForm, type VoucherType } from './issueVoucherForm';

interface IssueVoucherModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const FORM_ID = 'issue-voucher-form';
const TYPE_OPTIONS = [
  { label: 'Recovery', value: 'RECOVERY' },
  { label: 'Exchange', value: 'EXCHANGE' },
];

async function postVoucher(form: VoucherForm): Promise<string> {
  const res = await fetch('/api/vouchers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(voucherPayload(form)),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `Failed to issue voucher (HTTP ${res.status})`);
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: { voucher_ref?: string }; error?: string } | null;
  if (!json?.success) throw new Error(json?.error ?? `Failed to issue voucher (HTTP ${res.status})`);
  return json.data?.voucher_ref ?? '—';
}

export default function IssueVoucherModal({ open, onClose, onCreated }: IssueVoucherModalProps) {
  const { canEdit } = useModulePermissions('vouchers');
  const [form, setForm] = useState<VoucherForm>(EMPTY_VOUCHER);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof VoucherForm>(key: K, value: VoucherForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof Omit<VoucherForm, 'type'>) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value) });

  function handleClose() {
    if (submitting) return;
    setForm(EMPTY_VOUCHER);
    setFormError(null);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const ref = await postVoucher(form);
      toast.success(`Voucher ${ref} issued`);
      setForm(EMPTY_VOUCHER);
      onCreated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to issue voucher';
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
      title="Issue voucher"
      size="lg"
      dirty={isVoucherDirty(form) && !submitting}
      footer={<ModalFooter primaryLabel="Issue voucher" form={FORM_ID} loading={submitting} />}
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Type" required value={form.type} onChange={(e) => set('type', e.target.value as VoucherType)} options={TYPE_OPTIONS} />
          <Input
            label="Amount"
            unit="SGD"
            type="number"
            min="0"
            step="0.01"
            {...text('amount')}
            placeholder="e.g. 50.00"
            disabled={!canEdit('amount')}
            title={canEdit('amount') ? undefined : 'Not permitted for your role'}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <LookupCombobox
            kind="customer"
            id="voucher-customer"
            label="Customer"
            value={form.customerName}
            onChange={(v, opt) => setForm((f) => ({ ...f, customerName: v, customerCode: opt?.hint ?? f.customerCode }))}
            allowFreeText
            placeholder="Search customers"
          />
          <Input label="Customer code" {...text('customerCode')} placeholder="Fills from the customer" />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Vehicle ID" {...text('vehicleId')} placeholder="Internal vehicle ID" />
          <DateField id="voucher-valid-until" label="Valid until" value={form.validUntil} onChange={(v) => set('validUntil', v)} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Breakdown ID" {...text('breakdownId')} placeholder="Optional" />
          <Input label="Job ID" {...text('jobId')} placeholder="Optional" />
        </div>

        <Textarea label="Notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional remarks" />

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
