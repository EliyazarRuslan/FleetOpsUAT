'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { todaySg } from '@/lib/sgTime';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import { OUTCOME_OPTIONS, type TestDriveOutcome } from './types';

interface TestDriveForm {
  vehicleNumber: string;
  driverName: string;
  date: string;
  purpose: string;
  outcome: TestDriveOutcome;
  notes: string;
}

function emptyForm(defaultVehicle: string): TestDriveForm {
  return {
    vehicleNumber: defaultVehicle,
    driverName: '',
    date: todaySg(),
    purpose: '',
    outcome: 'PASS',
    notes: '',
  };
}

interface LogTestDriveModalProps {
  open: boolean;
  /** Pre-fill the vehicle field (e.g. opened from a row). */
  defaultVehicleNumber?: string;
  onClose: () => void;
  onLogged?: () => void;
}

/**
 * Lightweight "Log Test Drive" capture. Posts to the self-contained
 * `/api/lta-inspections/test-drive` route, which records a `rental_events`
 * row with `event_type = 'TEST_DRIVE'` and the details packed into `notes`.
 */
export default function LogTestDriveModal({
  open,
  defaultVehicleNumber = '',
  onClose,
  onLogged,
}: LogTestDriveModalProps) {
  const [form, setForm] = useState<TestDriveForm>(() => emptyForm(defaultVehicleNumber));
  const [error, setError] = useState<string | null>(null);

  // Re-seed the form each time the modal opens (no useEffect — sync on the
  // open transition, matching the ChargeFormModal pattern).
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setForm(emptyForm(defaultVehicleNumber));
    setError(null);
  }
  if (!open && wasOpen) {
    setWasOpen(false);
  }

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess fires onLogged(), and the parent (lta-inspections page) invalidates ['lta-inspections'] in that callback
  const mutation = useMutation({
    mutationFn: async () => {
      const vehicleNumber = form.vehicleNumber.trim();
      const driverName = form.driverName.trim();
      if (!vehicleNumber) throw new Error('Vehicle number is required');
      if (!driverName) throw new Error('Driver name is required');
      if (!form.date) throw new Error('Date is required');

      const res = await fetch('/api/lta-inspections/test-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleNumber,
          driverName,
          date: form.date,
          purpose: form.purpose.trim() || undefined,
          outcome: form.outcome,
          notes: form.notes.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || 'Failed to log test drive');
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new Error(json?.error || 'Failed to log test drive');
      }
      return json;
    },
    onSuccess: () => {
      toast.success('Test drive logged');
      onLogged?.();
      onClose();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      toast.error(msg);
    },
  });

  const update = <K extends keyof TestDriveForm>(field: K, value: TestDriveForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <Modal open={open} onClose={onClose} title="Log Test Drive" size="lg">
      <form
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation; preventDefault keeps Enter-to-submit semantics
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Vehicle Number"
            required
            value={form.vehicleNumber}
            onChange={(e) => update('vehicleNumber', e.target.value)}
            placeholder="e.g. SBA1234A"
          />
          <Input
            label="Driver Name"
            required
            value={form.driverName}
            onChange={(e) => update('driverName', e.target.value)}
            placeholder="e.g. Tan Wei Ming"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Date"
            required
            type="date"
            value={form.date}
            onChange={(e) => update('date', e.target.value)}
          />
          <Select
            label="Outcome"
            required
            value={form.outcome}
            onChange={(e) => update('outcome', e.target.value as TestDriveOutcome)}
            options={OUTCOME_OPTIONS.map((o) => ({ label: o.label, value: o.value }))}
          />
        </div>

        <Input
          label="Purpose"
          value={form.purpose}
          onChange={(e) => update('purpose', e.target.value)}
          placeholder="e.g. Post-repair verification"
        />

        <Textarea
          label="Notes"
          rows={3}
          value={form.notes}
          onChange={(e) => update('notes', e.target.value)}
          placeholder="Optional observations"
        />

        {error && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{error}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            Log Test Drive
          </Button>
        </div>
      </form>
    </Modal>
  );
}
