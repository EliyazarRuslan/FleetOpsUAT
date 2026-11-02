'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import { CHANNEL_OPTIONS, type Channel } from './types';

interface CreateIntakeModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export default function CreateIntakeModal({ open, onClose, onCreated }: CreateIntakeModalProps) {
  const [channel, setChannel] = useState<Channel>('CALL');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setChannel('CALL');
    setVehicleNumber('');
    setCustomerName('');
    setCustomerCode('');
    setCustomerPhone('');
    setSummary('');
    setFormError(null);
  }

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  async function lookupVehicle() {
    const vn = vehicleNumber.trim();
    if (!vn) return;
    setLookingUp(true);
    try {
      const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(vn)}`);
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json?.success) {
        if (json.data.customer && !customerName) setCustomerName(json.data.customer);
        if (json.data.customerCode && !customerCode) setCustomerCode(json.data.customerCode);
      }
    } catch {
      // Lookup is best-effort autofill; manual entry still works.
    } finally {
      setLookingUp(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!customerName.trim() && !vehicleNumber.trim()) {
      setFormError('Provide a customer name or a vehicle plate.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { channel };
      if (vehicleNumber.trim()) payload.vehicleNumber = vehicleNumber.trim();
      if (customerName.trim()) payload.customerName = customerName.trim();
      if (customerCode.trim()) payload.customerCode = customerCode.trim();
      if (customerPhone.trim()) payload.customerPhone = customerPhone.trim();
      if (summary.trim()) payload.summary = summary.trim();

      const res = await fetch('/api/call-intakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Failed to create intake (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const msg = json?.error ?? `Failed to create intake (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        setSubmitting(false);
        return;
      }
      toast.success('Intake recorded');
      reset();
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
    <Modal open={open} onClose={handleClose} title="New Intake" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Channel"
            required
            value={channel}
            onChange={(e) => setChannel(e.target.value as Channel)}
            options={CHANNEL_OPTIONS}
          />
          <Input
            label="Vehicle Plate"
            value={vehicleNumber}
            onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
            onBlur={lookupVehicle}
            placeholder="e.g. GBC1234A"
            disabled={lookingUp}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Customer Name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder={lookingUp ? 'Looking up…' : 'Auto-fills from plate'}
          />
          <Input
            label="Customer Code"
            value={customerCode}
            onChange={(e) => setCustomerCode(e.target.value)}
            placeholder="Optional"
          />
        </div>

        <Input
          label="Customer Phone"
          value={customerPhone}
          onChange={(e) => setCustomerPhone(e.target.value)}
          placeholder="Optional"
        />

        <Textarea
          label="Notes"
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="What did the customer report?"
        />

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Saving...' : 'Record Intake'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
