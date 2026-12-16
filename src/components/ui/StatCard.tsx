'use client';

import { useEffect, useRef, useState } from 'react';
import { fmtMoneyCompact, fmtMoneyExact } from '@/lib/format/number';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from './controlStates';
import { Skeleton } from './Skeleton';
import { LEGACY_TONE, VALUE_TONE_CLASS, formatStatValue, isZeroValue, type LegacyStatTone } from './stat/statValue';

export interface StatDelta {
  value: number;
  label?: string;
  /** Which direction is good news. Default 'up'. */
  goodWhen?: 'up' | 'down';
}

/** When supplied, money takes precedence over a preformatted value. */
export type StatCardProps = (
  | { value: string | number; money?: number | null }
  | { value?: never; money: number | null }
) & {
  label?: string;
  /** Optional muted line under the value. */
  sub?: React.ReactNode;
  delta?: StatDelta;
  /** Status tone for the VALUE only — applied when the value is non-zero. */
  tone?: LegacyStatTone;
  onClick?: () => void;
  /** Filter cards: pressed state. */
  selected?: boolean;
  loading?: boolean;
  /** StatStrip announces loading once for the whole row. */
  announceLoading?: boolean;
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
};

function DeltaLine({ delta }: { delta: StatDelta }) {
  const good = (delta.goodWhen ?? 'up') === 'up' ? delta.value >= 0 : delta.value <= 0;
  return (
    <p className={cn('mt-1 text-xs font-medium tabular-nums', good ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]')}>
      {delta.value > 0 ? '+' : ''}{delta.value}%{delta.label ? ` ${delta.label}` : ''}
    </p>
  );
}

function MoneyValue({ exact, compact, clickable }: { exact: string; compact: string; clickable: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const value = ref.current;
    if (!value || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const clipped = value.scrollWidth > value.clientWidth;
      setOverflow(clipped);
      if (!clipped) setExpanded(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(value);
    void document.fonts?.ready?.then(() => {
      if (ref.current === value) measure();
    });
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {/* Measure the unwrapped exact text even while the card shows a shorter amount. */}
      <span
        ref={ref}
        aria-hidden
        data-amount={exact}
        className="invisible absolute inset-x-0 overflow-hidden whitespace-nowrap before:content-[attr(data-amount)]"
      />
      {!overflow ? exact : clickable ? (
        <span title={exact}>{compact}<span className="sr-only"> ({exact})</span></span>
      ) : (
        <button
          type="button"
          className={cn('touch-hit max-w-full cursor-pointer text-left wrap-anywhere underline decoration-dotted underline-offset-4', FOCUS_RING)}
          title={exact}
          aria-label={expanded ? exact : `${compact} (${exact})`}
          aria-expanded={expanded}
          onClick={() => setExpanded(open => !open)}
        >
          {expanded ? exact : compact}
        </button>
      )}
    </>
  );
}

/**
 * KPI card: 12px muted label, 24px neutral value, optional sub-text and
 * delta. The value is coloured only when `tone` signals a real status AND the
 * value is non-zero. No icons, no accent borders.
 */
export default function StatCard(props: StatCardProps) {
  const { value = '—', money, delta, tone = 'neutral', onClick, selected, loading } = props;
  const label = props.label ?? props.title ?? '';
  const sub = props.sub ?? props.subtitle ?? props.detail;
  const resolvedDelta = delta ?? (props.trend ? { value: props.trend.value, label: props.trend.label } : undefined);
  const semantic = LEGACY_TONE[tone] ?? 'neutral';
  const exact = loading ? '' : money === undefined ? formatStatValue(value) : fmtMoneyExact(money);
  const compact = loading || money === undefined ? exact : fmtMoneyCompact(money);
  const canCompact = compact !== exact;
  const toneClass = loading || isZeroValue(exact) ? VALUE_TONE_CLASS.neutral : VALUE_TONE_CLASS[semantic];
  const body = (
    <>
      <p className="signature-label text-xs font-medium text-neutral-500">{label}</p>
      <div className={cn('signature-value mt-1 text-xl font-semibold leading-tight tabular-nums', toneClass, canCompact && 'relative w-full')}>
        {loading ? (
          <>
            <div data-skeleton aria-hidden="true">
              <Skeleton className="h-[1lh] w-20 max-w-full" />
            </div>
            {props.announceLoading !== false && <span className="sr-only" role="status">Loading</span>}
          </>
        ) : canCompact ? (
          <MoneyValue key={exact} exact={exact} compact={compact} clickable={!!onClick} />
        ) : exact}
      </div>
      {sub && <p className="signature-detail mt-0.5 text-xs text-neutral-500">{sub}</p>}
      {resolvedDelta && <DeltaLine delta={resolvedDelta} />}
    </>
  );
  const shell = 'signature-stat min-w-0 rounded-lg border bg-surface-raised px-4 py-3 text-left';

  if (!onClick) return <div className={cn(shell, 'border-neutral-200')}>{body}</div>;
  const interactive = cn(
    shell,
    'interactive w-full transition-colors',
    selected ? 'border-ink ring-1 ring-ink' : 'border-neutral-200 hover:border-neutral-300 hover:bg-[var(--color-muted-bg)]',
  );

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected ?? false}
      className={cn(interactive, 'dashboard-touch focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink')}
    >
      {body}
    </button>
  );
}
