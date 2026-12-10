'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { isValidVehiclePlate, VEHICLE_PLATE_MESSAGE } from '@/lib/vehiclePlate';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { compactPlate } from '@/app/m/(app)/assignments/detailing/_components/condition/legStart';

interface RentalLegQuestionProps {
  onPick: (leg: RentalLeg, plate?: string) => void;
}

const CHOICES: readonly { value: RentalLeg; label: string }[] = [
  { value: 'open', label: 'Open rental' },
  { value: 'close', label: 'Close rental' },
];

/**
 * A rental voucher is an Open or a Close. A Close is about the car the CCR
 * takes back, which no job names here, so its plate is asked — and used only
 * from the button or Enter, never on every keystroke or on leaving the box.
 */
export default function RentalLegQuestion({ onPick }: RentalLegQuestionProps) {
  const plateId = useId();
  const [closing, setClosing] = useState(false);
  const [typed, setTyped] = useState('');
  const valid = isValidVehiclePlate(compactPlate(typed));
  const commit = () => {
    if (valid) onPick('close', compactPlate(typed));
  };
  return (
    <section aria-labelledby="rental-leg-question" className="card animate-voucher-rise p-4">
      <h2 id="rental-leg-question" className="m-0 text-base font-semibold text-[var(--color-charcoal)]">
        Open or close?
      </h2>
      <p className="m-0 mt-1 text-mobile-support text-neutral-600">Open: the car goes out to the customer. Close: the car comes back.</p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {CHOICES.map((choice) => (
          <button
            key={choice.value}
            type="button"
            aria-pressed={choice.value === 'close' ? closing : undefined}
            onClick={() => (choice.value === 'open' ? onPick('open') : setClosing(true))}
            className="interactive min-h-14 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-mobile-body font-semibold text-[var(--color-charcoal)] hover:border-[var(--color-primary)] aria-pressed:border-[var(--color-primary)]"
          >
            {choice.label}
          </button>
        ))}
      </div>

      {closing && (
        <div className="mt-4 flex flex-col gap-2">
          <Input
            id={plateId}
            label="Car coming back"
            required
            inputSize="lg"
            value={typed}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Plate of the car you take back"
            hint={typed !== '' && !valid ? VEHICLE_PLATE_MESSAGE : 'Needed before its Close voucher can start.'}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              commit();
            }}
          />
          <Button type="button" variant="command" onClick={commit} disabled={!valid} className="self-start">
            Continue
          </Button>
        </div>
      )}
    </section>
  );
}
