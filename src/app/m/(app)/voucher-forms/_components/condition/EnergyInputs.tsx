'use client';

import { cn } from '@/lib/utils';
import { FUEL_LEVELS } from '@/lib/vehicleVouchers/types';
import { parsePct } from './readingsModel';

/**
 * Fuel in eighths, E … F, as nine tap segments lit up to the level — the same
 * gauge face as the voucher's paper fuel field. Re-tapping the level clears it.
 */
export function FuelGauge({ value, onChange, disabled, labelId }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean; labelId: string }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-9 overflow-hidden rounded-lg border border-[var(--color-charcoal)] bg-white shadow-[var(--shadow-card)]">
      {FUEL_LEVELS.map((level, i) => {
        const lit = value !== null && i <= value;
        const on = value === i;
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`Fuel ${level}`}
            disabled={disabled}
            onClick={() => onChange(on ? null : i)}
            className={cn(
              'interactive relative min-h-12 border-l border-[var(--color-warm-border)] font-mono text-3xs font-bold first:border-l-0 disabled:cursor-default min-[360px]:text-mobile-label',
              lit ? 'bg-[var(--color-primary)] text-charcoal' : 'bg-white text-neutral-600',
              on && 'shadow-[inset_0_-3px_0_var(--color-primary-dark)]',
            )}
          >
            {level}
          </button>
        );
      })}
    </div>
  );
}

/** EV state of charge: a slider for the thumb, a number box for precision. */
export function EvBattery({ value, onChange, disabled, labelId }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean; labelId: string }) {
  const pct = value ?? 0;
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex-1">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={pct}
          disabled={disabled}
          aria-labelledby={labelId}
          aria-valuetext={value === null ? 'Not set' : `${value}%`}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-12 w-full cursor-pointer accent-[var(--color-success)] disabled:cursor-default"
        />
      </div>
      <label className="flex h-12 w-24 items-center rounded-lg border border-[var(--color-warm-border)] bg-white px-3 focus-within:border-charcoal">
        <input
          aria-label="Battery percent"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={value === null ? '' : String(value)}
          disabled={disabled}
          placeholder="—"
          onChange={(e) => onChange(parsePct(e.target.value))}
          className="w-full min-w-0 bg-transparent text-right font-mono text-mobile-body tabular-nums text-charcoal focus:outline-none"
        />
        <span aria-hidden className="pl-1 font-mono text-mobile-support text-neutral-500">%</span>
      </label>
    </div>
  );
}
