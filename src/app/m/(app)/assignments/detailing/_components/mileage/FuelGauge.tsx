import { cn } from '@/lib/utils';
import { FUEL_EIGHTHS_MAX, FUEL_LABELS } from '@/lib/vehicleReadings';

const SEGMENTS = Array.from({ length: FUEL_EIGHTHS_MAX }, (_, i) => i + 1);

/** Segment colour by how full the tank is — low reads like the car's warning light. */
function fillTone(value: number): string {
  if (value <= 1) return 'bg-[var(--color-gb-alert)]';
  if (value <= 2) return 'bg-[var(--color-primary)]';
  return 'bg-[var(--color-success)]';
}

interface FuelGaugeProps {
  /** Eighths 0 (E) … 8 (F); null until the CCR taps a level. */
  value: number | null;
  onChange: (eighths: number) => void;
  disabled?: boolean;
}

/**
 * Fuel level picker shaped like the car's own gauge: an E stop plus eight
 * segments to F. Tapping a segment fills up to it. A radio group underneath,
 * so every stop is a real, labelled control.
 */
export default function FuelGauge({ value, onChange, disabled }: FuelGaugeProps) {
  const tone = value == null ? '' : fillTone(value);
  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Fuel level" className="flex items-stretch gap-1">
        <button
          type="button"
          role="radio"
          aria-checked={value === 0}
          aria-label="Empty"
          disabled={disabled}
          onClick={() => onChange(0)}
          className={cn(
            'interactive flex h-11 w-10 shrink-0 items-center justify-center rounded-md border font-mono text-sm font-bold transition-colors',
            value === 0
              ? 'border-[var(--color-gb-alert)] bg-[var(--color-gb-alert-soft)] text-[var(--color-gb-alert)]'
              : 'border-[var(--color-warm-border)] text-neutral-500',
          )}
        >
          E
        </button>
        {SEGMENTS.map((n) => {
          const filled = value != null && n <= value;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${FUEL_LABELS[n]} tank`}
              disabled={disabled}
              onClick={() => onChange(n)}
              className={cn(
                'interactive h-11 min-w-0 flex-1 rounded-md border transition-colors duration-150',
                filled ? `${tone} border-transparent` : 'border-[var(--color-warm-border)] bg-white',
                n === 4 && 'mr-0.5', // visual half-tank break
              )}
            />
          );
        })}
      </div>
      <div className="flex items-baseline justify-between font-mono text-mobile-label uppercase tracking-label text-neutral-500">
        <span>E</span>
        <span className="text-sm font-bold normal-case tracking-normal text-charcoal" aria-live="polite">
          {value == null ? 'Tap the fuel level' : value === 0 ? 'Empty' : value === FUEL_EIGHTHS_MAX ? 'Full' : `${FUEL_LABELS[value]} tank`}
        </span>
        <span>F</span>
      </div>
    </div>
  );
}
