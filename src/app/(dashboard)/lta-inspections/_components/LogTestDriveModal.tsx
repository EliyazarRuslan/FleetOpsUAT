'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField } from '@/components/ui/form/DateField';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { todaySg } from '@/lib/sgTime';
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
  return { vehicleNumber: defaultVehicle, driverName: '', date: todaySg(), purpose: '', outcome: 'PASS', notes: '' };
}

interface LogTestDriveModalProps {
  open: boolean;
  /** Pre-fill the vehicle field (e.g. opened from a row). */
  defaultVehicleNumber?: string;
  onClose: () => void;
  onLogged?: () => void;
}

const FORM_ID = 'log-test-drive-form';
const HINT_ID = 'log-test-drive-missing';

async function postTestDrive(form: TestDriveForm) {
  const res = await fetch('/api/lta-inspections/test-drive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      vehicleNumber: form.vehicleNumber.trim(),
      driverName: form.driverName.trim(),
      date: form.date,
      purpose: form.purpose.trim() || undefined,
      outcome: form.outcome,
      notes: form.notes.trim() || undefined,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || 'Failed to log test drive');
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!json?.success) throw new Error(json?.error || 'Failed to log test drive');
  return json;
}

/**
 * Lightweight "Log test drive" capture. Posts to the self-contained
 * `/api/lta-inspections/test-drive` route, which records a `rental_events`
 * row with `event_type = 'TEST_DRIVE'` and the details packed into `notes`.
 */
export default function LogTestDriveModal({ open, defaultVehicleNumber = '', onClose, onLogged }: LogTestDriveModalProps) {
  const [form, setForm] = useState<TestDriveForm>(() => emptyForm(defaultVehicleNumber));
  const [error, setError] = useState<string | null>(null);

  // Re-seed the form each time the modal opens (sync on the open transition, no effect).
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setForm(emptyForm(defaultVehicleNumber));
    setError(null);
  }
  if (!open && wasOpen) setWasOpen(false);

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess fires onLogged(), and the parent (lta-inspections page) invalidates ['lta-inspections'] in that callback
  const mutation = useMutation({
    mutationFn: () => postTestDrive(form),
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

  const update = <K extends keyof TestDriveForm>(field: K, value: TestDriveForm[K]) => setForm((prev) => ({ ...prev, [field]: value }));
  const initial = emptyForm(defaultVehicleNumber);
  const dirty = (Object.keys(initial) as (keyof TestDriveForm)[]).some((k) => form[k] !== initial[k]);
  const missing = missingFields([
    { label: 'Vehicle', value: form.vehicleNumber },
    { label: 'Driver', value: form.driverName },
    { label: 'Date', value: form.date },
  ]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={modalTitle('Log test drive', defaultVehicleNumber)}
      size="lg"
      dirty={dirty && !mutation.isPending}
      footer={
        <ModalFooter
          primaryLabel="Log test drive"
          form={FORM_ID}
          loading={mutation.isPending}
          disabled={missing.length > 0}
          primaryDescribedBy={HINT_ID}
          hint={<SubmitHint id={HINT_ID} missing={missing} />}
        />
      }
    >
      <form
        id={FORM_ID}
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation; preventDefault keeps Enter-to-submit semantics
          e.preventDefault();
          if (missing.length) return;
          setError(null);
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <LookupCombobox
            kind="plate"
            id="test-drive-plate"
            label="Vehicle"
            required
            value={form.vehicleNumber}
            onChange={(v) => update('vehicleNumber', v)}
            allowFreeText
            placeholder="e.g. SBA1234A"
          />
          <Input
            label="Driver"
            required
            value={form.driverName}
            onChange={(e) => update('driverName', e.target.value)}
            placeholder="e.g. Tan Wei Ming"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DateField id="test-drive-date" label="Date" required value={form.date} onChange={(v) => update('date', v)} />
          <Select
            label="Outcome"
            required
            value={form.outcome}
            onChange={(e) => update('outcome', e.target.value as TestDriveOutcome)}
            options={OUTCOME_OPTIONS}
          />
        </div>

        <Input
          label="Purpose"
          value={form.purpose}
          onChange={(e) => update('purpose', e.target.value)}
          placeholder="e.g. Post-repair verification"
        />

        <Textarea label="Notes" rows={3} value={form.notes} onChange={(e) => update('notes', e.target.value)} placeholder="Optional observations" />

        {error && <ErrorInlineAlert message={error} />}
      </form>
    </Modal>
  );
}
