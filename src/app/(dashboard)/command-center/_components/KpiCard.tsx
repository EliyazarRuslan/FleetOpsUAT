'use client';

interface KpiCardProps {
  label: string;
  value: string | number;
  accent?: boolean;
  size?: 'sm' | 'lg';
  className?: string;
}

/**
 * Goldbell Classic KPI card. size=lg cards live inside a flex-wrap rail (md+);
 * flex-1 + min-w-[100px] lets them share row width and wrap onto a new line
 * instead of horizontal-scrolling.
 */
export default function KpiCard({ label, value, accent = false, size = 'sm', className = '' }: KpiCardProps) {
  const pad = size === 'lg' ? 'flex-1 min-w-[100px] basis-[100px] px-4 py-2' : 'px-3 py-2';
  const valCls = size === 'lg' ? 'text-xl' : 'text-lg';
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative overflow-hidden rounded-md border border-[var(--color-gb-divider)] bg-white ${pad} text-center transition-shadow hover:shadow-sm ${className}`}
    >
      <span
        className={`absolute left-0 top-0 h-full w-[3px] ${accent ? 'bg-[var(--color-gb-gold)]' : 'bg-[var(--color-gb-divider)]'}`}
      />
      <dl className="contents">
        <dd
          className={`font-display ${valCls} font-extrabold leading-tight tabular-nums ${accent ? 'text-[var(--color-gb-gold-deep)]' : 'text-[var(--color-gb-ink-heading)]'}`}
        >
          {value}
        </dd>
        <dt className="truncate text-xs uppercase tracking-section text-[var(--color-gb-ink-soft)]">
          {label}
        </dt>
      </dl>
    </div>
  );
}
