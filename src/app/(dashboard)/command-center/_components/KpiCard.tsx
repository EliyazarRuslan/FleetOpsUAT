'use client';

interface KpiCardProps {
  label: string;
  value: string | number;
  accent?: boolean;
  danger?: boolean;
  size?: 'sm' | 'lg';
  className?: string;
  onClick?: () => void;
}

/**
 * Goldbell Classic KPI card. size=lg cards live inside a flex-wrap rail (md+);
 * flex-1 + min-w-[100px] lets them share row width and wrap onto a new line
 * instead of horizontal-scrolling.
 */
export default function KpiCard({ label, value, accent = false, danger = false, size = 'sm', className = '', onClick }: KpiCardProps) {
  const pad = size === 'lg' ? 'flex-1 min-w-[100px] basis-[100px] px-4 py-2' : 'px-3 py-2';
  const valCls = size === 'lg' ? 'text-xl' : 'text-lg';
  const border = danger ? 'border-red-200' : 'border-[var(--color-gb-divider)]';
  const bg = danger ? 'bg-red-50/60' : 'bg-white';
  const bar = danger
    ? 'bg-[var(--color-danger)]'
    : accent
      ? 'bg-[var(--color-gb-gold)]'
      : 'bg-[var(--color-gb-divider)]';
  const valColor = danger
    ? 'text-[var(--color-danger)]'
    : accent
      ? 'text-[var(--color-gb-gold-deep)]'
      : 'text-[var(--color-gb-ink-heading)]';
  const shell = `relative overflow-hidden rounded-md border ${border} ${bg} ${pad} text-center transition-shadow hover:shadow-sm ${className}`;
  const body = (
    <>
      <span className={`absolute left-0 top-0 h-full w-[3px] ${bar}`} />
      <dl className="contents">
        <dd
          className={`font-display ${valCls} font-extrabold leading-tight tabular-nums ${valColor}`}
        >
          {value}
        </dd>
        <dt className="truncate text-xs uppercase tracking-section text-[var(--color-gb-ink-soft)]">
          {label}
        </dt>
      </dl>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={`${shell} cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-gb-gold)]`}
      >
        {body}
      </button>
    );
  }

  return (
    <div role="group" aria-label={label} className={shell}>
      {body}
    </div>
  );
}
