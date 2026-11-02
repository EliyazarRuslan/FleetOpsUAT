'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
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
    mutationFn: async () => {
      const amount = parseFloat(form.amount);
      if (Number.isNaN(amount) || amount < 0) {
        throw new Error('Amount must be a non-negative number');
      }
      const taxAmount = form.taxAmount.trim() === '' ? undefined : parseFloat(form.taxAmount);
      if (taxAmount !== undefined && (Number.isNaN(taxAmount) || taxAmount < 0)) {
        throw new Error('Tax amount must be a non-negative number');
      }

      if (isEdit) {
        const body = {
          amount,
          taxAmount,
          category: form.category,
          description: form.description || undefined,
          customerName: form.customerName,
          vehicleId: form.vehicleId || undefined,
        };
        const res = await fetch(`/api/customer-charges/${charge.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error((errJson as { error?: string }).error || 'Failed to update charge');
        }
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.error || 'Failed to update charge');
        return json;
      }

      // Create
      const body: Record<string, unknown> = {
        sourceType: form.sourceType,
        customerCode: form.customerCode,
        customerName: form.customerName,
        vehicleId: form.vehicleId || undefined,
        category: form.category,
        amount,
        taxAmount,
        description: form.description || undefined,
      };
      if (form.sourceType === 'BREAKDOWN') body.breakdownId = form.breakdownId;
      if (form.sourceType === 'JOB') body.jobId = form.jobId;
      if (form.sourceType === 'QUOTATION') {
        const qid = parseInt(form.quotationId, 10);
        if (Number.isNaN(qid) || qid <= 0) throw new Error('Quotation ID must be a positive integer');
        body.quotationId = qid;
      }

      const res = await fetch('/api/customer-charges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Failed to create charge');
      }
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create charge');
      return json;
    },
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

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit ${charge.charge_ref}` : 'New Customer Charge'} size="lg">
      <form
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Source Type"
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
          <Input
            label="Customer Code"
            required={!isEdit}
            value={form.customerCode}
            onChange={(e) => update('customerCode', e.target.value)}
            disabled={isEdit}
            placeholder="e.g. ACME001"
          />
          <Input
            label="Customer Name"
            required
            value={form.customerName}
            onChange={(e) => update('customerName', e.target.value)}
            placeholder="e.g. Acme Pte Ltd"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Vehicle ID"
            value={form.vehicleId}
            onChange={(e) => update('vehicleId', e.target.value)}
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
            label="Amount (SGD)"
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
            label="Tax Amount (SGD)"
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

        {error && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{error}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {isEdit ? 'Save Changes' : 'Create Charge'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
