'use client';

import { fmtMonth } from '@/lib/format/date';
import { todaySg } from '@/lib/sgTime';
import { CHART, CHART_GRID_STROKE, ChartEmpty } from '@/components/charts';
import StatStrip from '@/components/ui/stat/StatStrip';
import { fmtCount, fmtMoney } from '@/lib/format/number';
import {
  fmtDayShort,
  isPastMonth,
  pulseDelta,
  pulsePeriodLabel,
  pulseStats,
  sparklineBars,
  type PulseDelta,
  type SparkBar,
} from './ledger.helpers';
import type { EarningsPulse as EarningsPulseData } from './types';

/**
 * Earnings Pulse — the strip above the two incentive tables. Month-to-date
 * net, the four sources it came from and a projection to the last day of the
 * month as a neutral StatStrip, the swing vs last month, and a daily
 * sparkline where roster-duty days glow gold and today is pinned.
 */
export default function EarningsPulse({ pulse }: { pulse: EarningsPulseData }) {
  const today = todaySg();
  const bars = sparklineBars(pulse.daily, today);
  const delta = pulseDelta(pulse.monthToDate, pulse.previousMonth);
  const dutyDays = bars.filter((b) => b.slot != null).length;
  const complete = isPastMonth(pulse.month, today);

  return (
    <section className="card overflow-hidden" aria-labelledby="earnings-pulse-title">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-warm-border)] px-5 py-3">
        <h2 id="earnings-pulse-title" className="section-title">
          Earnings · {fmtMonth(pulse.month)} · {pulsePeriodLabel(pulse.month, today)}
        </h2>
        <DeltaBadge delta={delta} />
      </header>

      <div className="space-y-4 p-5">
        <StatStrip items={pulseStats(pulse, complete)} hideWhenAllZero={false} />
        <div className="min-w-0">
          <p className="text-xs font-medium text-neutral-500">
            Daily net · {dutyDays > 0 ? `${fmtCount(dutyDays, 'roster duty day')} in gold` : 'no roster duty this month'}
          </p>

          <Sparkline bars={bars} />
        </div>
      </div>
    </section>
  );
}

/* ── pieces ─────────────────────────────────────────────────────────── */

function DeltaBadge({ delta }: { delta: PulseDelta | null }) {
  if (!delta) {
    return <span className="text-xs text-neutral-500">No previous month to compare</span>;
  }
  const tone =
    delta.direction === 'up'
      ? 'text-[var(--status-success-fg)]'
      : delta.direction === 'down'
        ? 'text-[var(--status-danger-fg)]'
        : 'text-neutral-600';
  const glyph = delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '■';
  return (
    <p className={`text-xs font-semibold tabular-nums ${tone}`}>
      <span aria-hidden className="mr-1 text-xs">{glyph}</span>
      {delta.amount >= 0 ? '+' : '−'}{fmtMoney(Math.abs(delta.amount))}
      {delta.pct != null && <span className="ml-1 font-normal opacity-80">({delta.pct >= 0 ? '+' : ''}{delta.pct}%)</span>}
      <span className="ml-1 font-normal text-neutral-500">vs last month</span>
    </p>
  );
}


const BAR_W = 6;
const BAR_GAP = 3;
const CHART_H = 56;
const BASELINE = CHART_H - 6;

function barFill(bar: SparkBar): string {
  if (bar.isFuture) return CHART_GRID_STROKE;
  if (bar.slot != null) return CHART.primaryLight;
  return bar.net > 0 ? CHART.charcoal : CHART.neutral;
}

function barTitle(bar: SparkBar): string {
  const slot = bar.slot != null ? ` · roster No. ${bar.slot}` : '';
  return `${fmtDayShort(bar.date)} · ${fmtMoney(bar.net)}${slot}${bar.isToday ? ' · today' : ''}`;
}

function Sparkline({ bars }: { bars: SparkBar[] }) {
  const width = bars.length * (BAR_W + BAR_GAP);
  const earned = bars.filter((b) => b.net > 0).length;
  if (earned === 0) return <ChartEmpty height={56} className="mt-2" />;
  return (
    <svg
      viewBox={`0 0 ${width} ${CHART_H}`}
      className="mt-2 h-14 w-full"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Daily net incentives for the month — ${fmtCount(earned, 'day')} with earnings`}
    >
      <line x1={0} x2={width} y1={BASELINE + 0.5} y2={BASELINE + 0.5} stroke={CHART_GRID_STROKE} strokeWidth={1} />
      {bars.map((bar, i) => {
        const h = Math.max((bar.heightPct / 100) * (BASELINE - 8), bar.net > 0 ? 2 : 1);
        const x = i * (BAR_W + BAR_GAP);
        return (
          <g key={bar.date}>
            <title>{barTitle(bar)}</title>
            <rect x={x} y={BASELINE - h} width={BAR_W} height={h} rx={1.5} fill={barFill(bar)} opacity={bar.isFuture ? 0.6 : 1} />
            {bar.isToday && (
              <polygon points={`${x},${CHART_H} ${x + BAR_W},${CHART_H} ${x + BAR_W / 2},${BASELINE + 2}`} fill={CHART.primary} />
            )}
          </g>
        );
      })}
    </svg>
  );
}
