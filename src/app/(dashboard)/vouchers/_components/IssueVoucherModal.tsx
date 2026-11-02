'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';

interface IssueVoucherModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

interface ApiResponse {
  success: boolean;
  data?: { voucher_ref?: string };
  error?: string;
}

type VoucherType = 'RECOVERY' | 'EXCHANGE';

export default function IssueVoucherModal({ open, onClose, onCreated }: IssueVoucherModalProps) {
  const { canEdit } = useModulePermissions('vouchers');
  const [type, setType] = useState<VoucherType>('RECOVERY');
  const [breakdownId, setBreakdownId] = useState('');
  const [jobId, setJobId] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [amount, setAmount] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function resetForm() {
    setType('RECOVERY');
    setBreakdownId('');
    setJobId('');
    setCustomerCode('');
    setCustomerName('');
    setVehicleId('');
    setAmount('');
    setValidUntil('');
    setNotes('');
    setFormError(null);
  }

  function handleClose() {
    if (submitting) return;
    resetForm();
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { type };
      if (breakdownId.trim()) payload.breakdownId = breakdownId.trim();
      if (jobId.trim()) payload.jobId = jobId.trim();
      if (customerCode.trim()) payload.customerCode = customerCode.trim();
      if (customerName.trim()) payload.customerName = customerName.trim();
      if (vehicleId.trim()) payload.vehicleId = vehicleId.trim();
      if (amount.trim()) {
        const num = parseFloat(amount);
        if (Number.isFinite(num) && num >= 0) payload.amount = num;
      }
      if (validUntil.trim()) {
        // End of the Singapore day the operator picked — the offset is stated
        // so the expiry does not shift with the device's zone.
        payload.validUntil = new Date(`${validUntil}T23:59:59+08:00`).toISOString();
      }
      if (notes.trim()) payload.notes = notes.trim();

      const res = await fetch('/api/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = (err as { error?: string }).error ?? `Failed to issue voucher (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        setSubmitting(false);
        return;
      }
      const json: ApiResponse = await res.json();
      if (!json.success) {
        const msg = json.error ?? `Failed to issue voucher (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        setSubmitting(false);
        return;
      }
      const ref = json.data?.voucher_ref ?? '—';
      toast.success(`Voucher ${ref} issued`);
      resetForm();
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
    <Modal open={open} onClose={handleClose} title="Issue Voucher" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Type"
            required
            value={type}
            onChange={(e) => setType(e.target.value as VoucherType)}
            options={[
              { label: 'Recovery', value: 'RECOVERY' },
              { label: 'Exchange', value: 'EXCHANGE' },
            ]}
          />
          <Input
            label="Amount (SGD)"
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 50.00"
            disabled={!canEdit('amount')}
            title={canEdit('amount') ? undefined : 'Not permitted for your role'}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Customer Code"
            value={customerCode}
            onChange={(e) => setCustomerCode(e.target.value)}
            placeholder="e.g. GBC1234"
          />
          <Input
            label="Customer Name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Display name"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Vehicle ID"
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            placeholder="Internal vehicle ID"
          />
          <Input
            label="Valid Until"
            type="date"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Breakdown ID"
            value={breakdownId}
            onChange={(e) => setBreakdownId(e.target.value)}
            placeholder="Optional"
          />
          <Input
            label="Job ID"
            value={jobId}
            onChange={(e) => setJobId(e.target.value)}
            placeholder="Optional"
          />
        </div>

        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional remarks"
        />

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Issuing...' : 'Issue Voucher'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
