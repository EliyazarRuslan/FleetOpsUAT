'use client';

import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import type { ReadingRole } from '@/lib/vehicleReadings';

export interface StartVehicleOption {
  role: ReadingRole;
  vehicleNumber: string;
  vehicleModel: string;
}

interface StartVehiclePickerProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Omit<StartVehicleOption, 'role'>;
  replacement: Omit<StartVehicleOption, 'role'>;
  onPick: (role: ReadingRole) => void;
}

const ROLE_TEXT: Record<ReadingRole, { title: string; hint: string }> = {
  USER: { title: 'Customer vehicle', hint: "The customer's own vehicle — the one being serviced" },
  REPLACEMENT: { title: 'Replacement vehicle', hint: 'The loan vehicle you are bringing to or from the customer' },
};

function VehicleChoice({ role, vehicleNumber, vehicleModel, onPick }: StartVehicleOption & { onPick: (role: ReadingRole) => void }) {
  const t = ROLE_TEXT[role];
  return (
    <button
      type="button"
      onClick={() => onPick(role)}
      className="interactive group flex w-full items-center gap-4 rounded-xl border-2 border-[var(--color-warm-border)] bg-white px-4 py-4 text-left transition-colors hover:border-[var(--color-primary)] focus-visible:border-[var(--color-primary)] active:bg-[var(--color-cream)]"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-[var(--color-charcoal)] font-display text-xs font-bold uppercase tracking-label text-[var(--color-primary)]">
        {role === 'USER' ? 'CUST' : 'REPL'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-xs font-bold uppercase tracking-eyebrow text-neutral-500">{t.title}</span>
        <span className="mt-0.5 block font-mono text-xl font-semibold tracking-tight text-charcoal">{vehicleNumber || '—'}</span>
        <span className="block break-words text-xs text-neutral-500">{vehicleModel || t.hint}</span>
      </span>
      <span aria-hidden="true" className="text-neutral-300 transition-colors group-hover:text-[var(--color-primary)]">›</span>
    </button>
  );
}

/**
 * Which vehicle is the CCR reading at this visit's Start? Shown only when the
 * job has a tracked replacement; the pick drives the dashboard check sheet.
 * Spec: docs/superpowers/specs/2026-10-01-start-vehicle-choice-design.md
 */
export default function StartVehiclePicker(p: StartVehiclePickerProps) {
  return (
    <Dialog
      isOpen={p.isOpen}
      onClose={p.onClose}
      variant="sheet-bottom"
      ariaLabel="Which vehicle are you starting with?"
      footer={
        <Button type="button" variant="command" size="lg" className="w-full" onClick={p.onClose}>
          Not now
        </Button>
      }
    >
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">Start visit</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">Which vehicle are you with?</h2>
        <p className="mt-1 text-xs text-neutral-300">The dashboard check is filed against the vehicle you pick.</p>
      </div>
      <div className="flex flex-col gap-3 px-5 py-5">
        <VehicleChoice role="USER" {...p.customer} onPick={p.onPick} />
        <VehicleChoice role="REPLACEMENT" {...p.replacement} onPick={p.onPick} />
      </div>
    </Dialog>
  );
}
