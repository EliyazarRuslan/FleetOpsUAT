'use client';

import { cn } from '@/lib/utils';

export interface StatCardProps {
  /** gbcr style: `title` with icon + color */
  title?: string;
  /** fleetops style: `label` without icon */
  label?: string;
  value: string | number;
  /** gbcr `subtitle` / fleetops `detail` */
  subtitle?: string;
  detail?: string;
  icon?: string;
  color?: 'blue' | 'green' | 'yellow' | 'red' | 'purple' | 'indigo' | 'orange';
  tone?: 'neutral' | 'ready' | 'warning' | 'critical' | 'info';
  trend?: { value: number; label: string };
  onClick?: () => void;
}

/**
 * Icon pill color map — GBCR Industrial-Luxury spec:
 *  - yellow → gold (cream bg + deep-gold accessible text)
 *  - green  → emerald, orange → amber, red → red, blue → blue
 *  - purple/indigo kept as accent fallbacks (legacy callers)
 * Uses status-token §9 tones from DESIGN.md where applicable.
 */
const ICON_PILL_CLASSES: Record<NonNullable<StatCardProps['color']>, string> = {
  yellow: 'bg-[var(--color-primary-50)] text-[var(--color-primary-accessible)]',
  green: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  orange: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  red: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  blue: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  purple: 'bg-[var(--status-violet-bg)] text-[var(--status-violet-fg)]',
  indigo: 'bg-[var(--status-indigo-bg)] text-[var(--status-indigo-fg)]',
};

// Card tones keep the warm border but layer a subtle status tint — the
// status-token washes diluted toward white so the card shell stays airy.
const TONE_CLASSES: Record<string, string> = {
  neutral: '',
  ready: 'bg-[color-mix(in_srgb,var(--status-success-bg)_30%,white)]',
  warning: 'bg-[color-mix(in_srgb,var(--status-warning-bg)_30%,white)]',
  critical: 'bg-[color-mix(in_srgb,var(--status-danger-bg)_30%,white)]',
  info: 'bg-[color-mix(in_srgb,var(--status-info-bg)_30%,white)]',
};

export default function StatCard({
  title,
  label,
  value,
  subtitle,
  detail,
  icon,
  color,
  tone = 'neutral',
  trend,
  onClick,
}: StatCardProps) {
  const heading = title ?? label ?? '';
  const sub = subtitle ?? detail;
  const pillClass = color ? ICON_PILL_CLASSES[color] : ICON_PILL_CLASSES.yellow;

  // Canonical GBCR card shell: rounded-2xl + #E8E0D8 border + white bg + p-5.
  // Uses the `.crm-card` helper from globals.css as single source of truth.
  const shellClass = cn(
    'crm-card transition-colors',
    TONE_CLASSES[tone],
    onClick && 'cursor-pointer hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
  );

  const displayValue = typeof value === 'number' ? value.toLocaleString() : value;

  // Rich card (gbcr style) — icon + color present
  if (icon && color) {
    const inner = (
      <dl className="contents">
        <div className="flex items-start justify-between gap-3">
          <dt className="crm-caption leading-tight">
            {heading}
          </dt>
          <div
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg',
              pillClass,
            )}
            aria-hidden
          >
            <svg className="size-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={icon} />
            </svg>
          </div>
        </div>
        <dd className="mt-2 text-3xl font-bold leading-none tracking-tight tabular-nums text-charcoal">
          {displayValue}
        </dd>
        {sub && <dd className="mt-2 text-sm text-neutral-600">{sub}</dd>}
        {trend && (
          <dd className={cn('mt-2 text-sm font-semibold', trend.value >= 0 ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]')}>
            {trend.value >= 0 ? '+' : ''}{trend.value}% {trend.label}
          </dd>
        )}
      </dl>
    );

    return onClick ? (
      <button type="button" onClick={onClick} className={cn(shellClass, 'w-full text-left')} aria-label={heading}>
        {inner}
      </button>
    ) : (
      <div className={shellClass}>{inner}</div>
    );
  }

  // Simple card (fleetops style — label + value + sub)
  const body = (
    <dl className="contents">
      <dt className="crm-caption">
        {heading}
      </dt>
      <div className="mt-2 flex items-end justify-between gap-2">
        <dd className="text-3xl font-bold tracking-tight tabular-nums text-charcoal">
          {displayValue}
        </dd>
        {sub && <dd className="text-right text-xs leading-tight text-neutral-500">{sub}</dd>}
      </div>
      {trend && (
        <dd className={cn('mt-2 text-sm font-semibold', trend.value >= 0 ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]')}>
          {trend.value >= 0 ? '+' : ''}{trend.value}% {trend.label}
        </dd>
      )}
    </dl>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className={cn(shellClass, 'w-full text-left')} aria-label={heading}>
      {body}
    </button>
  ) : (
    <div className={shellClass}>{body}</div>
  );
}
