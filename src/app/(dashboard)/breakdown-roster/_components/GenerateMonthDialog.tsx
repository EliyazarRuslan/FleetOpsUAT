'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { ROSTER_SLOTS, SLOT_LABEL, type RosterCrewMember } from '@/lib/breakdownRoster/types';
import { apiFetch, errorMessage, jsonInit } from '../_lib/api';
import { fmtShortDate, generateFormError, wednesdaysIn, type CrewOrder, type GenerateForm } from '../_lib/rosterGrid.helpers';
import { QK_ROSTER } from '../_lib/rosterTypes';
import { fmtMonthLabel } from '../_lib/rosterUrl';

interface Props {
  month: string;
  seed: GenerateForm;
  crew: readonly RosterCrewMember[];
  onClose: () => void;
}

function OrderPicker({ order, crew, onChange }: { order: CrewOrder; crew: readonly RosterCrewMember[]; onChange: (next: CrewOrder) => void }) {
  const options = [{ label: '— pick —', value: '' }, ...crew.map((c) => ({ label: c.name, value: c.userId }))];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {ROSTER_SLOTS.map((slot, i) => (
        <Select
          key={slot}
          id={`gen-slot-${slot}`}
          label={SLOT_LABEL[slot]}
          selectSize="sm"
          value={order[i]}
          options={options}
          onChange={(e) => {
            const next = [...order] as CrewOrder;
            next[i] = e.target.value;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}

/** Pick the anchor Wednesday + who holds each slot that week; the rotation fills the month. */
export default function GenerateMonthDialog({ month, seed, crew, onClose }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<GenerateForm>(seed);
  const patch = (p: Partial<GenerateForm>) => setForm((f) => ({ ...f, ...p }));
  const problem = generateFormError(form);

  const generate = useMutation({
    mutationFn: () => apiFetch<{ written: number }>('/api/breakdown-roster/generate', jsonInit('POST', { month, ...form })),
    onSuccess: (res) => {
      toast.success(`Roster generated — ${res.written} day${res.written === 1 ? '' : 's'} written`);
      queryClient.invalidateQueries({ queryKey: [QK_ROSTER] });
      onClose();
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Generate failed')),
  });

  const wednesdayOptions = wednesdaysIn(month).map((d) => ({ value: d, label: fmtShortDate(d) }));

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="md"
      ariaLabelledBy="gen-title"
      blockBackdropClose
      header={
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">Breakdown roster</p>
          <h3 id="gen-title" className="text-sm font-semibold text-charcoal">Generate {fmtMonthLabel(month)}</h3>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">{problem ?? 'Ready — every date of the month will be filled.'}</p>
          <div className="flex gap-2">
            <Button variant="command" size="sm" onClick={onClose} disabled={generate.isPending}>Cancel</Button>
            <Button size="sm" onClick={() => generate.mutate()} disabled={problem !== null} loading={generate.isPending}>Generate</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 px-6 py-5">
        <p className="text-sm text-neutral-600">
          Each Wednesday the roles rotate: <span className="font-medium text-charcoal">Main ← Standby 2</span>,{' '}
          <span className="font-medium text-charcoal">Standby 2 ← Standby 3</span>,{' '}
          <span className="font-medium text-charcoal">Standby 3 ← Main</span>. Standby 3 is off on Saturday and Sunday.
        </p>
        <Select
          id="gen-start"
          label="Order applies from Wednesday"
          selectSize="sm"
          value={form.startWednesday}
          options={wednesdayOptions}
          onChange={(e) => patch({ startWednesday: e.target.value })}
        />
        <OrderPicker order={form.order} crew={crew} onChange={(order) => patch({ order })} />
        <label className="flex items-start gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={form.overwrite}
            onChange={(e) => patch({ overwrite: e.target.checked })}
            className="mt-0.5 size-4 accent-[var(--color-primary)]"
          />
          <span>
            Overwrite existing edits
            <span className="block text-xs text-neutral-500">Off: dates already on the roster keep their hand-made entries; only empty dates are filled.</span>
          </span>
        </label>
      </div>
    </Dialog>
  );
}
