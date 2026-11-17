'use client';

import { useId } from 'react';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import type { EnergyKind } from '@/lib/vehicleCondition/types';
import { cn } from '@/lib/utils';
import ComparePanel from './ComparePanel';
import { EvBattery, FuelGauge } from './EnergyInputs';
import { parseOdometer, readingsComplete, sourceLine, withEnergy, type ReadingSource, type Readings } from './readingsModel';

export interface ReadingsCardProps {
  readings: Readings;
  source: ReadingSource;
  confirmed: boolean;
  onChange: (next: Readings) => void;
  onConfirmedChange: (confirmed: boolean) => void;
  readOnly?: boolean;
  /** CHECK_IN only: comparison against the check-out baseline. */
  compare?: CompareResult | null;
}

const ENERGY: readonly { value: EnergyKind; label: string }[] = [
  { value: 'FUEL', label: 'Fuel' },
  { value: 'EV', label: 'Electric' },
];

/**
 * Odometer + fuel (eighths) or EV charge, prefilled from the visit's latest
 * dashboard reading with where it came from. The CCR confirms them before
 * signing; changing a value after confirming asks again.
 */
export default function ReadingsCard({ readings, source, confirmed, onChange, onConfirmedChange, readOnly = false, compare }: ReadingsCardProps) {
  const ids = { odo: useId(), energy: useId(), gauge: useId(), confirm: useId() };
  const complete = readingsComplete(readings);
  const edit = (next: Readings) => {
    onChange(next);
    if (confirmed) onConfirmedChange(false);
  };

  return (
    <section aria-label="Readings" className="flex flex-col gap-4 rounded-lg border border-[var(--color-warm-border)] bg-white p-3 min-[360px]:p-4">
      <header className="flex items-baseline justify-between gap-3">
        <h4 className="label-section text-neutral-600">Readings</h4>
        <p className={cn('text-mobile-label', source.kind === 'none' || source.kind === 'last' ? 'font-semibold text-[var(--color-primary-accessible)]' : 'text-neutral-600')}>
          {sourceLine(source)}
        </p>
      </header>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.odo} className="text-mobile-label font-semibold text-neutral-600">Odometer</label>
        <div className="flex h-14 items-center rounded-md border-2 border-[var(--color-charcoal)] bg-[var(--color-charcoal)] px-4 focus-within:ring-2 focus-within:ring-[var(--color-primary)]">
          <input
            id={ids.odo}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            readOnly={readOnly}
            value={readings.odometerKm === null ? '' : readings.odometerKm.toLocaleString('en-SG')}
            placeholder="000,000"
            onChange={(e) => edit({ ...readings, odometerKm: parseOdometer(e.target.value) })}
            className="w-full min-w-0 bg-transparent font-mono text-xl font-semibold tracking-wider tabular-nums text-white placeholder:text-neutral-500 focus:outline-none"
          />
          <span aria-hidden className="pl-2 font-mono text-mobile-support text-[var(--color-primary)]">km</span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span id={ids.energy} className="text-mobile-label font-semibold text-neutral-600">Energy</span>
        <div role="radiogroup" aria-labelledby={ids.energy} className="grid grid-cols-2 gap-2">
          {ENERGY.map((e) => (
            <button
              key={e.value}
              type="button"
              role="radio"
              aria-checked={readings.energy === e.value}
              disabled={readOnly}
              onClick={() => edit(withEnergy(readings, e.value))}
              className={cn(
                'interactive min-h-11 rounded-full border text-mobile-support font-semibold disabled:cursor-default',
                readings.energy === e.value ? 'border-charcoal bg-charcoal text-white' : 'border-[var(--color-warm-border)] bg-white text-charcoal',
              )}
            >
              {e.label}
            </button>
          ))}
        </div>
        {readings.energy && (
          <div className="flex flex-col gap-1.5 pt-1">
            <span id={ids.gauge} className="text-mobile-label text-neutral-600">
              {readings.energy === 'FUEL' ? 'Fuel level' : 'Battery charge'}
            </span>
            {readings.energy === 'FUEL' ? (
              <FuelGauge value={readings.fuelEighths} disabled={readOnly} labelId={ids.gauge} onChange={(v) => edit({ ...readings, fuelEighths: v })} />
            ) : (
              <EvBattery value={readings.batteryPct} disabled={readOnly} labelId={ids.gauge} onChange={(v) => edit({ ...readings, batteryPct: v })} />
            )}
          </div>
        )}
      </div>

      {compare && <ComparePanel compare={compare} energy={readings.energy} batteryPct={readings.batteryPct} />}

      {!readOnly && (
        <label
          htmlFor={ids.confirm}
          className={cn(
            'interactive flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border-2 px-4',
            confirmed ? 'border-[var(--color-success)] bg-[var(--status-success-bg)]' : 'border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]',
            !complete && 'cursor-not-allowed opacity-60',
          )}
        >
          <input
            id={ids.confirm}
            type="checkbox"
            role="switch"
            checked={confirmed}
            disabled={!complete}
            onChange={(e) => onConfirmedChange(e.target.checked)}
            className="size-5 shrink-0 accent-[var(--color-success)]"
          />
          <span className="flex flex-col">
            <span className="text-mobile-support font-semibold text-charcoal">Confirm readings</span>
            <span className="text-mobile-label text-neutral-600">
              {complete ? 'I checked the dashboard — these are right.' : 'Enter the odometer and fuel / battery first.'}
            </span>
          </span>
        </label>
      )}
    </section>
  );
}
