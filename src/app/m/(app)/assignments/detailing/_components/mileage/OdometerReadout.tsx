import { cn } from '@/lib/utils';
import { CspSpan } from '@/components/security/Csp';


const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
/** A car odometer shows at least six wheels. */
const MIN_WHEELS = 6;

interface OdometerReadoutProps {
  /** Reading to display; null renders blank wheels. */
  km: number | null;
  /** Visual tone of the wheels — `alert` when the reading is invalid. */
  tone?: 'default' | 'alert';
  size?: 'lg' | 'sm';
  className?: string;
}

/**
 * Mechanical odometer — each digit is a wheel (a 0–9 strip) that rolls to
 * its value with `transform` only, staggered right-to-left like the real
 * thing. Leading wheels stay dim until the reading reaches them. Decorative:
 * the reading is announced once through the visually-hidden label.
 */
export default function OdometerReadout({ km, tone = 'default', size = 'lg', className }: OdometerReadoutProps) {
  const text = km == null ? '' : String(km);
  const wheels = Math.max(MIN_WHEELS, text.length);
  const padded = text.padStart(wheels, ' ');

  return (
    <div className={cn('inline-flex items-end gap-2', className)}>
      <span className="sr-only">{km == null ? 'No reading' : `${km.toLocaleString('en-SG')} kilometres`}</span>
      <div
        aria-hidden="true"
        className={cn(
          'flex gap-[3px] rounded-lg bg-[var(--color-charcoal)] p-1.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)]',
          tone === 'alert' && 'ring-2 ring-[var(--color-gb-alert)]',
        )}
      >
        {[...padded].map((ch, i) => {
          const lit = ch !== ' ';
          const digit = lit ? Number(ch) : 0;
          return (
            <span
              // Wheels are positional — the key IS the wheel index.
              // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a wheel's identity is its position on the odometer; values roll within a fixed wheel
              key={i}
              className={cn(
                'relative overflow-hidden rounded-[3px] font-mono font-semibold tabular-nums',
                'bg-[var(--color-charcoal)] bg-gradient-to-b from-white/[0.05] via-white/[0.14] to-white/[0.05]',
                size === 'lg' ? 'h-11 w-8 text-[1.65rem] leading-[2.75rem]' : 'h-7 w-5 text-base leading-7',
              )}
            >
              <CspSpan
                className="block transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                style={{
                  transform: `translateY(-${digit * 10}%)`,
                  transitionDelay: `${(wheels - 1 - i) * 35}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span
                    key={d}
                    className={cn(
                      'block text-center',
                      lit ? 'text-[var(--color-surface-raised)]' : 'text-white/15',
                    )}
                  >
                    {d}
                  </span>
                ))}
              </CspSpan>
              {/* Drum curvature: shade top and bottom edges of each wheel. */}
              <span className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/45" />
            </span>
          );
        })}
      </div>
      <span
        aria-hidden="true"
        className={cn(
          'font-mono font-bold uppercase tracking-label text-[var(--color-primary)]',
          size === 'lg' ? 'pb-1 text-sm' : 'text-mobile-label',
        )}
      >
        km
      </span>
    </div>
  );
}
