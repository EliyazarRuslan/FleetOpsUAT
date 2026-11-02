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

type Trend = NonNullable<StatCardProps['trend']>;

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
  ready: 'bg-[color-mix(in_srgb,var(--status-success-bg)_30%,var(--color-surface-raised))]',
  warning: 'bg-[color-mix(in_srgb,var(--status-warning-bg)_30%,var(--color-surface-raised))]',
  critical: 'bg-[color-mix(in_srgb,var(--status-danger-bg)_30%,var(--color-surface-raised))]',
  info: 'bg-[color-mix(in_srgb,var(--status-info-bg)_30%,var(--color-surface-raised))]',
};

/** Signed trend line shared by both card styles. */
function TrendLine({ trend }: { trend: Trend }) {
  const positive = trend.value >= 0;
  return (
    <dd data-direction={positive ? 'up' : 'down'} className={cn('signature-trend mt-2 text-sm font-semibold', positive ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]')}>
      {positive ? '+' : ''}{trend.value}% {trend.label}
    </dd>
  );
}

interface BodyProps {
  heading: string;
  displayValue: string;
  sub?: string;
  trend?: Trend;
}

/** Rich card (gbcr style) — icon pill beside the caption. */
function RichStatBody({ heading, displayValue, sub, trend, icon, pillClass }: BodyProps & { icon: string; pillClass: string }) {
  return (
    <dl className="contents">
      <div className="flex items-start justify-between gap-3">
        <dt className="signature-label crm-caption leading-tight">
          {heading}
        </dt>
        <div
          className={cn(
            'signature-icon flex size-9 shrink-0 items-center justify-center rounded-lg',
            pillClass,
          )}
          aria-hidden
        >
          <svg className="size-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={icon} />
          </svg>
        </div>
      </div>
      <dd className="signature-value mt-2 text-3xl font-bold leading-none tracking-tight tabular-nums text-ink">
        {displayValue}
      </dd>
      {sub && <dd className="signature-detail mt-2 text-sm text-neutral-600">{sub}</dd>}
      {trend && <TrendLine trend={trend} />}
    </dl>
  );
}

/** Simple card (fleetops style) — label + value + sub. */
function SimpleStatBody({ heading, displayValue, sub, trend }: BodyProps) {
  return (
    <dl className="contents">
      <dt className="signature-label crm-caption">
        {heading}
      </dt>
      <div className="signature-reading mt-2 flex items-end justify-between gap-2">
        <dd className="signature-value text-3xl font-bold tracking-tight tabular-nums text-ink">
          {displayValue}
        </dd>
        {sub && <dd className="signature-detail text-right text-xs leading-tight text-neutral-500">{sub}</dd>}
      </div>
      {trend && <TrendLine trend={trend} />}
    </dl>
  );
}

/** Clickable cards become a button; static ones stay a div. */
function StatShell({
  shellClass,
  heading,
  tone,
  onClick,
  children,
}: {
  shellClass: string;
  heading: string;
  tone: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(shellClass, 'interactive w-full text-left')} data-tone={tone} aria-label={heading}>
      {children}
    </button>
  ) : (
    <div className={shellClass} data-tone={tone}>{children}</div>
  );
}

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
    'crm-card signature-stat transition-colors',
    TONE_CLASSES[tone],
    onClick && 'cursor-pointer hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1',
  );

  const displayValue = typeof value === 'number' ? value.toLocaleString() : value;

  return (
    <StatShell shellClass={shellClass} heading={heading} tone={tone === 'neutral' ? color ?? tone : tone} onClick={onClick}>
      {icon && color ? (
        <RichStatBody heading={heading} displayValue={displayValue} sub={sub} trend={trend} icon={icon} pillClass={pillClass} />
      ) : (
        <SimpleStatBody heading={heading} displayValue={displayValue} sub={sub} trend={trend} />
      )}
    </StatShell>
  );
}
