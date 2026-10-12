'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  CATEGORY_OPTIONS,
  SOURCE_OPTIONS,
  type ChargeCategory,
  type ChargeSourceType,
  type CustomerCharge,
} from './types';

interface CreateForm {
  sourceType: ChargeSourceType;
  breakdownId: string;
  jobId: string;
  quotationId: string;
  customerCode: string;
  customerName: string;
  vehicleId: string;
  category: ChargeCategory;
  amount: string;
  taxAmount: string;
  description: string;
}

const EMPTY_FORM: CreateForm = {
  sourceType: 'BREAKDOWN',
  breakdownId: '',
  jobId: '',
  quotationId: '',
  customerCode: '',
  customerName: '',
  vehicleId: '',
  category: 'MISC',
  amount: '',
  taxAmount: '',
  description: '',
};

function deriveFormFromCharge(charge: CustomerCharge): CreateForm {
  return {
    sourceType: charge.source_type,
    breakdownId: charge.breakdown_id ?? '',
    jobId: charge.job_id ?? '',
    quotationId: charge.quotation_id != null ? String(charge.quotation_id) : '',
    customerCode: charge.customer_code ?? '',
    customerName: charge.customer_name ?? '',
    vehicleId: charge.vehicle_id ?? '',
    category: (charge.category as ChargeCategory) ?? 'MISC',
    amount: charge.amount != null ? String(charge.amount) : '',
    taxAmount: charge.tax_amount != null ? String(charge.tax_amount) : '',
    description: charge.description ?? '',
  };
}

function parseAmounts(form: CreateForm): { amount: number; taxAmount: number | undefined } {
  const amount = parseFloat(form.amount);
  if (Number.isNaN(amount) || amount < 0) throw new Error('Amount must be a non-negative number');
  const taxAmount = form.taxAmount.trim() === '' ? undefined : parseFloat(form.taxAmount);
  if (taxAmount !== undefined && (Number.isNaN(taxAmount) || taxAmount < 0)) {
    throw new Error('Tax amount must be a non-negative number');
  }
  return { amount, taxAmount };
}

async function sendCharge(url: string, method: 'POST' | 'PATCH', body: unknown, failure: string) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as { error?: string }).error || failure);
  }
  const json = await res.json();
  if (!json.success) throw new Error(json.error || failure);
  return json;
}

function createBody(form: CreateForm, amounts: ReturnType<typeof parseAmounts>): Record<string, unknown> {
  const body: Record<string, unknown> = {
    sourceType: form.sourceType,
    customerCode: form.customerCode,
    customerName: form.customerName,
    vehicleId: form.vehicleId || undefined,
    category: form.category,
    ...amounts,
    description: form.description || undefined,
  };
  if (form.sourceType === 'BREAKDOWN') body.breakdownId = form.breakdownId;
  if (form.sourceType === 'JOB') body.jobId = form.jobId;
  if (form.sourceType === 'QUOTATION') {
    const qid = parseInt(form.quotationId, 10);
    if (Number.isNaN(qid) || qid <= 0) throw new Error('Quotation ID must be a positive integer');
    body.quotationId = qid;
  }
  return body;
}

/** Validates and POSTs (create) or PATCHes (edit) the charge. */
async function saveCharge(form: CreateForm, charge: CustomerCharge | null) {
  const amounts = parseAmounts(form);
  if (charge) {
    const body = {
      ...amounts,
      category: form.category,
      description: form.description || undefined,
      customerName: form.customerName,
      vehicleId: form.vehicleId || undefined,
    };
    return sendCharge(`/api/customer-charges/${charge.id}`, 'PATCH', body, 'Failed to update charge');
  }
  return sendCharge('/api/customer-charges', 'POST', createBody(form, amounts), 'Failed to create charge');
}

interface ChargeFormModalProps {
  open: boolean;
  charge: CustomerCharge | null;
  onClose: () => void;
}

/**
 * Combined Create + Edit modal.
 * - When `charge` is null → POST (full payload, sourceType editable).
 * - When `charge` is provided → PATCH (sourceType + linked id locked; only editable fields submitted).
 */
export default function ChargeFormModal({ open, charge, onClose }: ChargeFormModalProps) {
  const isEdit = charge !== null;
  const queryClient = useQueryClient();
  const { canEdit } = useModulePermissions('customer-charges');
  const [form, setForm] = useState<CreateForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  // Re-seed form whenever the modal is opened with a different charge / opens for create.
  // We avoid useEffect by syncing on prop change via a key reset in parent — instead we
  // detect a mismatch by comparing the modal `open` transition.
  const formKey = isEdit ? `edit-${charge.id}` : 'create';
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (open && lastKey !== formKey) {
    setLastKey(formKey);
    setForm(isEdit ? deriveFormFromCharge(charge) : EMPTY_FORM);
    setError(null);
  }
  if (!open && lastKey !== null) {
    setLastKey(null);
  }

  const mutation = useMutation({
    mutationFn: () => saveCharge(form, charge),
    onSuccess: () => {
      toast.success(isEdit ? 'Charge updated' : 'Charge created');
      queryClient.invalidateQueries({ queryKey: ['customer-charges'] });
      onClose();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      toast.error(msg);
    },
  });

  const update = <K extends keyof CreateForm>(field: K, value: CreateForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };
  const baseline = isEdit ? deriveFormFromCharge(charge) : EMPTY_FORM;
  const dirty = (Object.keys(form) as (keyof CreateForm)[]).some((k) => form[k] !== baseline[k]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit charge · ${charge.charge_ref}` : 'New customer charge'}
      size="lg"
      dirty={dirty && !mutation.isPending}
      footer={
        <ModalFooter
          form="charge-form"
          primaryLabel={isEdit ? 'Save changes' : 'Create charge'}
          loading={mutation.isPending}
        />
      }
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form
        id="charge-form"
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ChargeFields form={form} update={update} isEdit={isEdit} canEdit={canEdit} />
        {error && <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">{error}</p>}
      </form>
    </Modal>
  );
}

interface ChargeFieldsProps {
  form: CreateForm;
  update: <K extends keyof CreateForm>(field: K, value: CreateForm[K]) => void;
  isEdit: boolean;
  canEdit: (field: string) => boolean;
}

function ChargeFields({ form, update, isEdit, canEdit }: ChargeFieldsProps) {
  return (
    <>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Select
        label="Source type"
        required
        value={form.sourceType}
        onChange={(e) => update('sourceType', e.target.value as ChargeSourceType)}
        options={SOURCE_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value }))}
        disabled={isEdit}
      />
      {form.sourceType === 'BREAKDOWN' && (
        <Input
          label="Breakdown ID"
          required
          value={form.breakdownId}
          onChange={(e) => update('breakdownId', e.target.value)}
          disabled={isEdit}
          placeholder="e.g. b1a2b3c4..."
        />
      )}
      {form.sourceType === 'JOB' && (
        <Input
          label="Job ID"
          required
          value={form.jobId}
          onChange={(e) => update('jobId', e.target.value)}
          disabled={isEdit}
          placeholder="e.g. ckj1..."
        />
      )}
      {form.sourceType === 'QUOTATION' && (
        <Input
          label="Quotation ID"
          required
          type="number"
          min="1"
          step="1"
          value={form.quotationId}
          onChange={(e) => update('quotationId', e.target.value)}
          disabled={isEdit}
          placeholder="e.g. 42"
        />
      )}
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <LookupCombobox
        kind="customer"
        id="charge-customer-name"
        label="Customer name"
        required
        allowFreeText
        value={form.customerName}
        onChange={(name, option) => {
          update('customerName', name);
          if (!isEdit && option?.hint) update('customerCode', option.hint);
        }}
        placeholder="Search customers"
      />
      <Input
        label="Customer code"
        required={!isEdit}
        value={form.customerCode}
        onChange={(e) => update('customerCode', e.target.value)}
        disabled={isEdit}
        placeholder="e.g. ACME001"
      />
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <LookupCombobox
        kind="plate"
        id="charge-vehicle"
        label="Vehicle plate"
        allowFreeText
        value={form.vehicleId}
        onChange={(plate) => update('vehicleId', plate)}
        placeholder="Optional"
      />
      <Select
        label="Category"
        required
        value={form.category}
        onChange={(e) => update('category', e.target.value as ChargeCategory)}
        options={CATEGORY_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value }))}
      />
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Input
        label="Amount"
        unit="SGD"
        required
        type="number"
        min="0"
        step="0.01"
        value={form.amount}
        onChange={(e) => update('amount', e.target.value)}
        disabled={!canEdit('amount')}
        title={canEdit('amount') ? undefined : 'Not permitted for your role'}
      />
      <Input
        label="Tax amount"
        unit="SGD"
        type="number"
        min="0"
        step="0.01"
        value={form.taxAmount}
        onChange={(e) => update('taxAmount', e.target.value)}
        placeholder="Optional"
        disabled={!canEdit('taxAmount')}
        title={canEdit('taxAmount') ? undefined : 'Not permitted for your role'}
      />
    </div>

    <Textarea
      label="Description"
      rows={3}
      value={form.description}
      onChange={(e) => update('description', e.target.value)}
      placeholder="Optional notes"
    />
    </>
  );
}
