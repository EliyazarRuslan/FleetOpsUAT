'use client';

import { cn } from '@/lib/utils';
import { LEGACY_TONE, VALUE_TONE_CLASS, formatStatValue, isZeroValue, type LegacyStatTone } from './stat/statValue';

export interface StatDelta {
  value: number;
  label?: string;
  /** Which direction is good news. Default 'up'. */
  goodWhen?: 'up' | 'down';
}

export interface StatCardProps {
  label?: string;
  value: string | number;
  /** Optional muted line under the value. */
  sub?: React.ReactNode;
  delta?: StatDelta;
  /** Status tone for the VALUE only — applied when the value is non-zero. */
  tone?: LegacyStatTone;
  onClick?: () => void;
  /** Filter cards: pressed state. */
  selected?: boolean;
  loading?: boolean;
  /** @deprecated use `label` */
  title?: string;
  /** @deprecated use `sub` */
  subtitle?: string;
  /** @deprecated use `sub` */
  detail?: string;
  /** @deprecated cards carry no icons; ignored */
  icon?: string;
  /** @deprecated per-card colours removed; ignored */
  color?: string;
  /** @deprecated use `delta` */
  trend?: { value: number; label: string };
}

function DeltaLine({ delta }: { delta: StatDelta }) {
  const good = (delta.goodWhen ?? 'up') === 'up' ? delta.value >= 0 : delta.value <= 0;
  return (
    <p className={cn('mt-1 text-xs font-medium tabular-nums', good ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]')}>
      {delta.value > 0 ? '+' : ''}{delta.value}%{delta.label ? ` ${delta.label}` : ''}
    </p>
  );
}

function StatBody({ label, value, sub, delta, toneClass }: { label: string; value: string; sub?: React.ReactNode; delta?: StatDelta; toneClass: string }) {
  return (
    <>
      <p className="signature-label text-xs font-medium text-neutral-500">{label}</p>
      <p className={cn('signature-value mt-1 text-xl font-semibold leading-tight tabular-nums', toneClass)}>{value}</p>
      {sub && <p className="signature-detail mt-0.5 text-xs text-neutral-500">{sub}</p>}
      {delta && <DeltaLine delta={delta} />}
    </>
  );
}

/**
 * KPI card: 12px muted label, 24px neutral value, optional sub-text and
 * delta. The value is coloured only when `tone` signals a real status AND the
 * value is non-zero. No icons, no accent borders.
 */
export default function StatCard(props: StatCardProps) {
  const { value, delta, tone = 'neutral', onClick, selected, loading } = props;
  const label = props.label ?? props.title ?? '';
  const sub = props.sub ?? props.subtitle ?? props.detail;
  const resolvedDelta = delta ?? (props.trend ? { value: props.trend.value, label: props.trend.label } : undefined);
  const semantic = LEGACY_TONE[tone] ?? 'neutral';
  const toneClass = loading ? 'text-neutral-300' : isZeroValue(value) ? VALUE_TONE_CLASS.neutral : VALUE_TONE_CLASS[semantic];
  const body = <StatBody label={label} value={loading ? '—' : formatStatValue(value)} sub={sub} delta={resolvedDelta} toneClass={toneClass} />;
  const shell = 'signature-stat min-w-0 rounded-lg border bg-surface-raised px-4 py-3 text-left';

  if (!onClick) return <div className={cn(shell, 'border-neutral-200')}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected ?? false}
      className={cn(
        shell,
        'interactive w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
        selected ? 'border-charcoal ring-1 ring-charcoal' : 'border-neutral-200 hover:border-neutral-300 hover:bg-[var(--color-muted-bg)]',
      )}
    >
      {body}
    </button>
  );
}
