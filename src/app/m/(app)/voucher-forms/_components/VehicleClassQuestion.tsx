'use client';

import Spinner from '@/components/ui/spinner';
import type { VehicleClass } from '@/lib/vehicleVouchers/types';

interface VehicleClassQuestionProps {
  /** No job was picked — there is no vehicle to go by yet. */
  manual: boolean;
  busy: boolean;
  error: string;
  onPick: (vehicleClass: VehicleClass) => void;
}

const CHOICES: readonly { value: VehicleClass; label: string; examples: string }[] = [
  { value: 'PASSENGER', label: 'Passenger', examples: 'Car, MPV, SUV' },
  { value: 'COMMERCIAL', label: 'Commercial', examples: 'Van, lorry, pick-up' },
];

/**
 * Asked once, after the job, only when the vehicle cannot tell Passenger from
 * Commercial (no job, or a fleet type the diagram rule does not know). The
 * answer picks the checklist and the title printed on the PDF.
 */
export default function VehicleClassQuestion({ manual, busy, error, onPick }: VehicleClassQuestionProps) {
  return (
    <section aria-labelledby="vehicle-class-question" className="card animate-voucher-rise p-4">
      <h2 id="vehicle-class-question" className="m-0 text-base font-semibold text-[var(--color-charcoal)]">
        Passenger or commercial?
      </h2>
      <p className="m-0 mt-1 text-mobile-support text-neutral-600">
        {manual ? 'No job, so there is no vehicle to go by.' : 'The vehicle’s type on the fleet list doesn’t say.'} This sets the
        checklist and the title on the PDF.
      </p>

      {error && (
        <p role="alert" className="mt-3 rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
          {error}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        {CHOICES.map((choice) => (
          <button
            key={choice.value}
            type="button"
            onClick={() => onPick(choice.value)}
            disabled={busy}
            className="interactive min-h-14 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-mobile-body font-semibold text-[var(--color-charcoal)] hover:border-[var(--color-primary)] disabled:opacity-50"
          >
            {choice.label}
          </button>
        ))}
      </div>
      <p className="m-0 mt-2 text-mobile-label text-neutral-600">
        {CHOICES.map((c) => `${c.label}: ${c.examples}`).join(' · ')}
      </p>

      {busy && (
        <p role="status" className="m-0 mt-3 flex items-center gap-2 text-mobile-support text-neutral-600">
          <Spinner size="sm" /> Starting the voucher…
        </p>
      )}
    </section>
  );
}
