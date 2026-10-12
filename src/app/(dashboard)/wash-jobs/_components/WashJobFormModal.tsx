'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import LookupCombobox from '@/components/ui/form/LookupCombobox';

interface WashForm {
  vehicleNumber: string;
  washVendor: string;
  notes: string;
}

const EMPTY: WashForm = { vehicleNumber: '', washVendor: '', notes: '' };

async function createWashJob(f: WashForm) {
  const res = await fetch('/api/wash-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vehicleNumber: f.vehicleNumber, washVendor: f.washVendor, notes: f.notes || undefined }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Could not schedule the wash');
  }
  return res.json();
}

/** "Schedule wash" dialog — mounted only while open, so its state starts fresh each time. */
export default function WashJobFormModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<WashForm>(EMPTY);
  const set = (key: keyof WashForm, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const mutation = useMutation({
    mutationFn: () => createWashJob(form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wash-jobs'] });
      onClose();
    },
  });
  const dirty = Object.values(form).some((v) => v.trim() !== '');

  return (
    <Modal
      open
      onClose={onClose}
      title="Schedule vehicle wash"
      size="md"
      dirty={dirty && !mutation.isPending}
      footer={<ModalFooter form="wash-form" primaryLabel="Schedule wash" loading={mutation.isPending} />}
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form
        id="wash-form"
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-3"
      >
        <LookupCombobox kind="plate" id="wash-plate" label="Vehicle plate" required allowFreeText value={form.vehicleNumber} onChange={(v) => set('vehicleNumber', v.toUpperCase())} />
        <Input id="wash-vendor" label="Wash vendor" required value={form.washVendor} onChange={(e) => set('washVendor', e.target.value)} placeholder="e.g. AutoSpa" />
        <Input id="wash-notes" label="Notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional remarks" />
        {mutation.isError && <p role="alert" className="text-xs text-[var(--color-danger)]">{mutation.error.message}</p>}
      </form>
    </Modal>
  );
}
