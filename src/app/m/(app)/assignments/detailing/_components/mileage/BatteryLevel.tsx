import { cn } from '@/lib/utils';
import { CspDiv } from '@/components/security/Csp';


function tone(pct: number): string {
  if (pct <= 15) return 'bg-[var(--color-gb-alert)]';
  if (pct <= 35) return 'bg-[var(--color-primary)]';
  return 'bg-[var(--color-success)]';
}

interface BatteryLevelProps {
  /** 0–100; null until the CCR sets it (the slider shows at 50, muted). */
  value: number | null;
  onChange: (pct: number) => void;
  disabled?: boolean;
}

/**
 * EV battery level: a battery glyph that fills as the slider moves, and the
 * % read out large. Stays "Not set" until the slider is touched, so an
 * untouched default is never mistaken for a reading.
 */
export default function BatteryLevel({ value, onChange, disabled }: BatteryLevelProps) {
  const shown = value ?? 50;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div aria-hidden="true" className="relative flex h-9 w-20 items-center rounded-md border-2 border-charcoal p-0.5">
          <CspDiv
            className={cn(
              'h-full origin-left rounded-sm transition-transform duration-300 motion-reduce:transition-none',
              value == null ? 'bg-neutral-200' : tone(value),
            )}
            style={{ width: '100%', transform: `scaleX(${shown / 100})` }}
          />
          <span className="absolute -right-1.5 top-1/2 h-3.5 w-1 -translate-y-1/2 rounded-r-sm bg-charcoal" />
        </div>
        <output
          aria-live="polite"
          className={cn('font-mono text-2xl font-semibold tabular-nums', value == null ? 'text-neutral-300' : 'text-charcoal')}
        >
          {value == null ? 'Not set' : `${value}%`}
        </output>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        disabled={disabled}
        aria-label="Battery level"
        aria-valuetext={value == null ? 'Not set' : `${value} percent`}
        onChange={(e) => onChange(Number(e.target.value))}
        // Touching the slider at its resting 50 fires no change — count it as set.
        onPointerUp={() => value == null && onChange(shown)}
        onKeyUp={() => value == null && onChange(shown)}
        className="h-11 w-full accent-[var(--color-primary)]"
      />
    </div>
  );
}
