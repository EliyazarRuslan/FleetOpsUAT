'use client';

import { todaySg } from '@/lib/sgTime';
import { CrownIcon } from './RosterSlotChip';
import {
  fmtDayShort,
  fmtMoney,
  lastDayOfMonth,
  pulseDelta,
  sparklineBars,
  type PulseDelta,
  type SparkBar,
} from './ledger.helpers';
import type { EarningsPulse as EarningsPulseData } from './types';

/**
 * Earnings Pulse — the strip above the two incentive tables. Month-to-date
 * net in one big figure, the four sources it came from, a projection to the
 * last day of the month, the swing vs last month, and a daily sparkline where
 * roster-duty days glow gold and today is pinned. Inline SVG, no chart lib.
 */
export default function EarningsPulse({ pulse }: { pulse: EarningsPulseData }) {
  const today = todaySg();
  const bars = sparklineBars(pulse.daily, today);
  const delta = pulseDelta(pulse.monthToDate, pulse.previousMonth);
  const dutyDays = bars.filter((b) => b.slot != null).length;

  return (
    <section className="card overflow-hidden" aria-labelledby="earnings-pulse-title">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-[3px] border-[var(--color-primary)] bg-charcoal px-5 py-3">
        <div>
          <p className="text-2xs font-semibold tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-on-dark)] uppercase">Earnings Pulse</p>
          <h2 id="earnings-pulse-title" className="font-display text-base font-semibold text-white">
            Month to date · {pulse.month}
          </h2>
        </div>
        <DeltaBadge delta={delta} />
      </header>

      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="min-w-0">
          <p className="text-3xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Net incentives earned</p>
          <p className="mt-1 font-display text-2xl font-extrabold leading-none text-ink tabular-nums">
            <span className="mr-1 text-lg font-semibold text-neutral-400">$</span>
            {fmtMoney(pulse.monthToDate)}
          </p>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Where it came from">
            <SourceChip label="Job incentives" value={pulse.detailing} />
            <SourceChip label="Recovery duty" value={pulse.recoveryDuty} gold />
            <SourceChip label="OT trips" value={pulse.otTrips} />
            <SourceChip label="Deductions" value={pulse.deductions} negative />
          </ul>
        </div>

        <div className="min-w-0">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-3xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
              Daily net · {dutyDays > 0 ? `${dutyDays} roster duty day${dutyDays === 1 ? '' : 's'} in gold` : 'no roster duty this month'}
            </p>
            <p className="text-xs text-neutral-600">
              Projected by {fmtDayShort(lastDayOfMonth(pulse.month))}:{' '}
              <span className="font-semibold text-ink tabular-nums">${fmtMoney(pulse.projectedMonthEnd)}</span>
            </p>
          </div>
          <Sparkline bars={bars} />
        </div>
      </div>
    </section>
  );
}

/* ── pieces ─────────────────────────────────────────────────────────── */

function DeltaBadge({ delta }: { delta: PulseDelta | null }) {
  if (!delta) {
    return <span className="text-2xs text-white/60">No previous month to compare</span>;
  }
  const tone =
    delta.direction === 'up'
      ? 'text-[var(--color-primary-on-dark)]'
      : delta.direction === 'down'
        ? 'text-red-300'
        : 'text-white/70';
  const glyph = delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '■';
  return (
    <p className={`text-xs font-semibold tabular-nums ${tone}`}>
      <span aria-hidden className="mr-1 text-3xs">{glyph}</span>
      {delta.amount >= 0 ? '+' : '−'}${fmtMoney(Math.abs(delta.amount))}
      {delta.pct != null && <span className="ml-1 font-normal opacity-80">({delta.pct >= 0 ? '+' : ''}{delta.pct}%)</span>}
      <span className="ml-1 font-normal text-white/60">vs last month</span>
    </p>
  );
}

function SourceChip({ label, value, gold, negative }: { label: string; value: number; gold?: boolean; negative?: boolean }) {
  const shell = negative
    ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
    : gold
      ? 'border-[var(--color-primary)]/50 bg-[var(--color-primary)]/10 text-ink'
      : 'border-[var(--color-warm-border)] bg-[var(--color-cream)]/70 text-ink';
  return (
    <li className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${shell}`}>
      {gold && <CrownIcon className="size-3 text-[var(--color-primary-dark)]" />}
      <span className={negative || gold ? '' : 'text-neutral-600'}>{label}</span>
      <span className="font-semibold tabular-nums">{negative && value > 0 ? '−' : ''}{fmtMoney(value)}</span>
    </li>
  );
}

const BAR_W = 6;
const BAR_GAP = 3;
const CHART_H = 56;
const BASELINE = CHART_H - 6;

function barFill(bar: SparkBar): string {
  if (bar.isFuture) return 'var(--color-warm-border)';
  if (bar.slot != null) return 'var(--color-primary)';
  return bar.net > 0 ? 'var(--color-charcoal)' : 'var(--color-neutral-300)';
}

function barTitle(bar: SparkBar): string {
  const slot = bar.slot != null ? ` · roster No. ${bar.slot}` : '';
  return `${fmtDayShort(bar.date)} · $${fmtMoney(bar.net)}${slot}${bar.isToday ? ' · today' : ''}`;
}

function Sparkline({ bars }: { bars: SparkBar[] }) {
  const width = bars.length * (BAR_W + BAR_GAP);
  const earned = bars.filter((b) => b.net > 0).length;
  return (
    <svg
      viewBox={`0 0 ${width} ${CHART_H}`}
      className="mt-2 h-14 w-full"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Daily net incentives for the month — ${earned} day${earned === 1 ? '' : 's'} with earnings`}
    >
      <line x1={0} x2={width} y1={BASELINE + 0.5} y2={BASELINE + 0.5} stroke="var(--color-warm-border)" strokeWidth={1} />
      {bars.map((bar, i) => {
        const h = Math.max((bar.heightPct / 100) * (BASELINE - 8), bar.net > 0 ? 2 : 1);
        const x = i * (BAR_W + BAR_GAP);
        return (
          <g key={bar.date}>
            <title>{barTitle(bar)}</title>
            <rect x={x} y={BASELINE - h} width={BAR_W} height={h} rx={1.5} fill={barFill(bar)} opacity={bar.isFuture ? 0.6 : 1} />
            {bar.isToday && (
              <polygon points={`${x},${CHART_H} ${x + BAR_W},${CHART_H} ${x + BAR_W / 2},${BASELINE + 2}`} fill="var(--color-primary-dark)" />
            )}
          </g>
        );
      })}
    </svg>
  );
}
