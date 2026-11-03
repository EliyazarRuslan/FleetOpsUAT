import { cn } from '@/lib/utils';
import { formatKm, serviceProgress, type ServiceState } from '@/lib/mileage';
import { CspDiv, CspSpan } from '@/components/security/Csp';


const TICKS = 10;

const TONE: Record<ServiceState, { fill: string; text: string }> = {
  ok: { fill: 'bg-[var(--color-success)]', text: 'text-[var(--color-success)]' },
  'due-soon': { fill: 'bg-[var(--color-primary)]', text: 'text-[var(--color-warning)]' },
  overdue: { fill: 'bg-[var(--color-gb-alert)]', text: 'text-[var(--color-gb-alert)]' },
  unknown: { fill: 'bg-neutral-400', text: 'text-neutral-600' },
};

function verdict(state: ServiceState, dueIn: number | null, sinceService: number): string {
  if (state === 'overdue' && dueIn != null) return `Service overdue by ${formatKm(-dueIn)} km`;
  if (dueIn != null) return `Next service in ${formatKm(dueIn)} km`;
  return `${formatKm(sinceService)} km since last service`;
}

interface ServiceGaugeProps {
  currentKm: number | null;
  lastServiceKm: number | null;
  nextServiceKm: number | null;
  /** `compact` drops the end labels (Vehicle section summary). */
  compact?: boolean;
}

/**
 * Service interval gauge — where the odometer reading sits between the last
 * and next service from the fleet master. A tick-marked track fills toward
 * the next service; the needle marks the reading. Renders nothing until
 * there is a reading and a last-service mileage to measure from.
 */
export default function ServiceGauge({ currentKm, lastServiceKm, nextServiceKm, compact = false }: ServiceGaugeProps) {
  const p = serviceProgress(currentKm, lastServiceKm, nextServiceKm);
  if (!p || lastServiceKm == null) return null;
  const tone = TONE[p.state];
  const pct = (p.ratio ?? 0) * 100;
  const label = verdict(p.state, p.dueIn, p.sinceService);

  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Service interval">
      <div className="flex items-baseline justify-between gap-2">
        <output className={cn('text-sm font-semibold', tone.text)} aria-live="polite">{label}</output>
        <span className="font-mono text-mobile-label text-neutral-500">+{formatKm(p.sinceService)} km</span>
      </div>

      {p.ratio != null && (
        <div className="relative h-3" aria-hidden="true">
          <div className="absolute inset-0 overflow-hidden rounded-full bg-neutral-200">
            <CspDiv
              className={cn('h-full origin-left transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none', tone.fill)}
              style={{ transform: `scaleX(${p.ratio})` }}
            />
          </div>
          {/* Interval ticks every 10%. */}
          <div className="absolute inset-0 flex justify-between px-px">
            {Array.from({ length: TICKS + 1 }, (_, i) => (
              <span key={i} className={cn('w-px bg-white/70', i % 5 === 0 ? 'h-full' : 'mt-1 h-1')} />
            ))}
          </div>
          {/* Needle — the reading. */}
          <CspSpan
            className="absolute inset-0 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
            style={{ transform: `translateX(${pct}%)` }}
          >
            <span className="absolute -top-1 left-0 h-5 w-1 -translate-x-1/2 rounded-full bg-[var(--color-charcoal)] shadow-[0_0_0_2px_var(--color-surface-raised)]" />
          </CspSpan>
        </div>
      )}

      {!compact && p.interval != null && nextServiceKm != null && (
        <div className="flex justify-between font-mono text-mobile-label uppercase tracking-label text-neutral-500">
          <span>Last {formatKm(lastServiceKm)}</span>
          <span>Next {formatKm(nextServiceKm)}</span>
        </div>
      )}
    </div>
  );
}
