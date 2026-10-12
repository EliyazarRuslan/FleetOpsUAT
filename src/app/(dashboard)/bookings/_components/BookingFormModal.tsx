'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField } from '@/components/ui/form/DateField';

interface BookingForm {
  vehicleNumber: string;
  customerName: string;
  customerCode: string;
  startDate: string;
  endDate: string;
  dailyRate: string;
  notes: string;
}

const EMPTY: BookingForm = {
  vehicleNumber: '',
  customerName: '',
  customerCode: '',
  startDate: '',
  endDate: '',
  dailyRate: '',
  notes: '',
};

async function createBooking(f: BookingForm) {
  const res = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      vehicleNumber: f.vehicleNumber,
      customerName: f.customerName,
      customerCode: f.customerCode || undefined,
      startDate: f.startDate,
      endDate: f.endDate,
      dailyRate: f.dailyRate ? parseFloat(f.dailyRate) : undefined,
      notes: f.notes || undefined,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Could not create booking');
  }
  return res.json();
}

/** "New booking" dialog — mounted only while open, so its state starts fresh each time. */
export default function BookingFormModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<BookingForm>(EMPTY);
  const set = <K extends keyof BookingForm>(key: K, value: BookingForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () => createBooking(form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      onClose();
    },
  });
  const dirty = (Object.keys(EMPTY) as (keyof BookingForm)[]).some((k) => form[k].trim() !== '');

  return (
    <Modal
      open
      onClose={onClose}
      title="New booking"
      size="lg"
      dirty={dirty && !mutation.isPending}
      footer={<ModalFooter primaryLabel="Create booking" onPrimary={() => mutation.mutate()} loading={mutation.isPending} />}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <BookingFields form={form} set={set} />
        {mutation.isError && (
          <p role="alert" className="text-xs text-[var(--color-danger)] sm:col-span-2">{mutation.error.message}</p>
        )}
      </div>
    </Modal>
  );
}

interface FieldsProps {
  form: BookingForm;
  set: <K extends keyof BookingForm>(key: K, value: BookingForm[K]) => void;
}

function BookingFields({ form, set }: FieldsProps) {
  return (
    <>
      <LookupCombobox kind="plate" id="booking-plate" label="Vehicle plate" required allowFreeText value={form.vehicleNumber} onChange={(v) => set('vehicleNumber', v.toUpperCase())} />
      <Input id="booking-rate" label="Daily rate" unit="SGD" type="number" step="0.01" min={0} value={form.dailyRate} onChange={(e) => set('dailyRate', e.target.value)} placeholder="e.g. 100" />
      <LookupCombobox
        kind="customer"
        id="booking-customer"
        label="Customer name"
        required
        allowFreeText
        value={form.customerName}
        onChange={(name, option) => {
          set('customerName', name);
          if (option?.hint) set('customerCode', option.hint);
        }}
        placeholder="Company or person"
      />
      <Input id="booking-customer-code" label="Customer code" value={form.customerCode} onChange={(e) => set('customerCode', e.target.value)} placeholder="e.g. C00001234" />
      <DateField id="booking-start" label="Start date" required value={form.startDate} onChange={(v) => set('startDate', v)} />
      <DateField id="booking-end" label="End date" required value={form.endDate} onChange={(v) => set('endDate', v)} min={form.startDate || undefined} />
      <Textarea id="booking-notes" label="Notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Additional booking notes…" className="sm:col-span-2" />
    </>
  );
}
