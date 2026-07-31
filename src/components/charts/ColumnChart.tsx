'use client';

import { useState } from 'react';
import { CHART, CHART_TEXT_MIN } from './chart-tokens';

// Static grid fractions — hoisted so they aren't reallocated every render.
const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];

// Geometry. Own layout rather than CHART_LAYOUT: columns need a deeper bottom
// pad for category labels and a wider left pad for formatted tick values.
const DEFAULT_W = 560;
const MIN_PAD_L = 40;
const PAD_R = 12;
const PAD_T = 18;
const PAD_B = 34;

// Mark specs (dataviz §marks): 2px of surface between adjacent marks, a 4px
// rounded data-end, and a bar no wider than it needs to be.
const GAP = 2;
const END_RADIUS = 4;
const MAX_BAR_W = 22;

// Approximate advance width of the chart's 12px label font, in viewBox units.
const CHAR_W = 6.6;

export interface ColumnSeries {
  key: string;
  label: string;
  color: string;
}

export interface ColumnDatum {
  label: string;
  values: Record<string, number>;
}

export interface ColumnChartProps {
  data: ColumnDatum[];
  series: ColumnSeries[];
  stacked?: boolean;
  height?: number;
  /** Full-precision reading for tooltips and the max label. */
  valueFormat?: (value: number) => string;
  /** Compact reading for axis ticks. Defaults to valueFormat. */
  axisFormat?: (value: number) => string;
  /** Names the measure when there is a single series and so no legend. */
  measureLabel?: string;
  /** Renders the category labels — pass a date formatter for a time axis. */
  formatLabel?: (raw: string) => string;
  /**
   * viewBox width. The chart scales to its container's full width, so this sets
   * the aspect ratio: a full-row card wants a wider box, otherwise the plot is
   * simply magnified and ends up far too tall.
   */
  viewWidth?: number;
}

/**
 * A rounded-top rectangle anchored to the baseline — square at the bottom so
 * stacked segments sit flush, rounded only at the data end.
 */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(END_RADIUS, h, w / 2);
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

/** A "nice" axis ceiling — a round number at or above the peak. */
function niceCeiling(max: number): number {
  if (max <= 0) return 5;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = step * magnitude;
    if (candidate >= max) return candidate;
  }
  return 10 * magnitude;
}

// ── Column chart — grouped or stacked vertical bars ───────────────────────
// Hand-rolled SVG in the same idiom as LineChart / AreaTrend: recessive grid,
// ink-token text, one axis, per-column hover with a hit target wider than the
// marks. Grouped mode puts one bar per series side by side; stacked mode shares
// one column with a 2px surface gap between segments and rounds only the top.
export default function ColumnChart({
  data,
  series,
  stacked = false,
  height = 240,
  valueFormat = (value) => String(value),
  axisFormat,
  measureLabel,
  formatLabel,
  viewWidth = DEFAULT_W,
}: ColumnChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const tick = axisFormat ?? valueFormat;
  const W = viewWidth;

  if (data.length === 0 || series.length === 0) {
    return <div className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</div>;
  }

  const H = height;
  const totals = data.map((d) => series.reduce((sum, s) => sum + Math.max(0, d.values[s.key] ?? 0), 0));
  const peakValue = stacked
    ? Math.max(...totals)
    : Math.max(...data.flatMap((d) => series.map((s) => Math.max(0, d.values[s.key] ?? 0))));
  const niceMax = niceCeiling(peakValue);

  // Left pad grows with the widest tick label, so a formatted money value like
  // "S$172.3k" can't be clipped by a fixed gutter.
  const tickLabels = GRID_LINES.map((g) => tick(niceMax * (1 - g)));
  const PAD_L = Math.max(MIN_PAD_L, Math.max(...tickLabels.map((l) => l.length)) * CHAR_W + 10);

  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const slotW = innerW / data.length;
  const y = (value: number) => PAD_T + innerH - (value / niceMax) * innerH;

  // One bar per column when stacked, one per series when grouped.
  const barW = stacked
    ? Math.min(MAX_BAR_W, slotW - GAP * 2)
    : Math.min(MAX_BAR_W, (slotW - GAP * (series.length + 1)) / series.length);

  const marks = data.flatMap((datum, di) => {
    const slotX = PAD_L + di * slotW;
    if (stacked) {
      const x = slotX + (slotW - barW) / 2;
      // Cumulative offsets computed up front rather than by mutating a closure
      // variable inside the map callback (rules-of-react purity — see Donut).
      const below = series.map((s, si) =>
        series.slice(0, si).reduce((sum, prior) => sum + Math.max(0, datum.values[prior.key] ?? 0), 0),
      );
      return series.flatMap((s, si) => {
        const value = Math.max(0, datum.values[s.key] ?? 0);
        if (value === 0) return [];
        const yTop = y(below[si] + value);
        const yBottom = y(below[si]);
        // Each segment but the top one gives up GAP off its top edge, so the
        // surface shows through between fills.
        const isTop = si === series.length - 1;
        const h = Math.max(0, yBottom - yTop - (isTop ? 0 : GAP));
        return [{ id: `${di}-${s.key}`, di, x, w: barW, y: yTop + (isTop ? 0 : GAP), h, color: s.color, rounded: isTop }];
      });
    }
    const groupW = barW * series.length + GAP * (series.length - 1);
    const startX = slotX + (slotW - groupW) / 2;
    return series.flatMap((s, si) => {
      const value = Math.max(0, datum.values[s.key] ?? 0);
      if (value === 0) return [];
      const yTop = y(value);
      return [{
        id: `${di}-${s.key}`,
        di,
        x: startX + si * (barW + GAP),
        w: barW,
        y: yTop,
        h: PAD_T + innerH - yTop,
        color: s.color,
        rounded: true,
      }];
    });
  });

  // Category labels: thin them out until the widest one fits its own share of
  // the axis, then truncate whatever is still too long. Driven by the formatted
  // label so a date axis gets "1 Jul" spacing, not "2026-07-01" spacing.
  const shownLabels = data.map((d) => (formatLabel ? formatLabel(d.label) : d.label));
  const widestLabel = Math.max(...shownLabels.map((l) => l.length), 1);
  const labelEvery = Math.max(1, Math.ceil((widestLabel * CHAR_W + 8) / slotW));
  const maxChars = Math.max(4, Math.floor((slotW * labelEvery - 8) / CHAR_W));
  const truncate = (text: string) => (text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text);

  // Selective direct label — the peak column only, never a number per mark.
  const peakIdx = totals.reduce((best, value, i) => (value > totals[best] ? i : best), 0);
  const grandTotal = totals.reduce((sum, value) => sum + value, 0);

  const ariaLabel = [
    series.length === 1 ? `${measureLabel ?? series[0].label} by category` : `${stacked ? 'Stacked' : 'Grouped'} columns: ${series.map((s) => s.label).join(', ')}`,
    `total ${valueFormat(grandTotal)}`,
    `peak ${valueFormat(totals[peakIdx])} at ${shownLabels[peakIdx]}`,
  ].join(', ');

  const hoverIdx = hover;
  const hoverDatum = hoverIdx === null ? null : data[hoverIdx];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {/* Recessive grid + value ticks */}
        {GRID_LINES.map((g, gi) => (
          <g key={g}>
            <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
            <text x={PAD_L - 6} y={PAD_T + innerH * g + 4} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">
              {tickLabels[gi]}
            </text>
          </g>
        ))}

        {/* Hover band behind the marks — a hit target wider than any bar */}
        {data.map((datum, di) => (
          <rect
            key={`slot-${datum.label}`}
            x={PAD_L + di * slotW}
            y={PAD_T}
            width={slotW}
            height={innerH}
            fill={hover === di ? CHART.charcoal : 'transparent'}
            opacity={hover === di ? 0.04 : 1}
            onMouseEnter={() => setHover(di)}
            onMouseLeave={() => setHover(null)}
            style={{ cursor: 'pointer' }}
          />
        ))}

        {/* Marks */}
        {marks.map((mark) => (
          <path
            key={mark.id}
            d={mark.rounded ? barPath(mark.x, mark.y, mark.w, mark.h) : `M${mark.x},${mark.y} h${mark.w} v${mark.h} h${-mark.w} Z`}
            fill={mark.color}
            opacity={hover === null || hover === mark.di ? 1 : 0.4}
            style={{ transition: 'opacity .15s', pointerEvents: 'none' }}
          />
        ))}

        {/* Peak label — the only number drawn on the plot. Anchored away from
            whichever edge it is near so a long money figure can't spill out. */}
        {hover === null && totals[peakIdx] > 0 && (() => {
          const text = valueFormat(totals[peakIdx]);
          const halfW = (text.length * CHAR_W) / 2;
          const center = PAD_L + peakIdx * slotW + slotW / 2;
          const overflowsRight = center + halfW > W - PAD_R;
          const overflowsLeft = center - halfW < PAD_L;
          return (
            <text
              x={overflowsRight ? W - PAD_R : overflowsLeft ? PAD_L : center}
              y={y(totals[peakIdx]) - 6}
              fontSize={CHART_TEXT_MIN}
              fontWeight={700}
              fill={CHART.charcoal}
              textAnchor={overflowsRight ? 'end' : overflowsLeft ? 'start' : 'middle'}
            >
              {text}
            </text>
          );
        })()}

        {/* Category labels */}
        {data.map((datum, di) =>
          di % labelEvery === 0 ? (
            <text
              key={`x-${datum.label}`}
              x={PAD_L + di * slotW + slotW / 2}
              y={H - 12}
              fontSize={CHART_TEXT_MIN}
              fill={CHART.text}
              textAnchor={di === 0 ? 'start' : di + labelEvery > data.length - 1 ? 'end' : 'middle'}
            >
              {truncate(shownLabels[di])}
            </text>
          ) : null,
        )}
      </svg>

      {/* Tooltip — HTML overlay so the type matches the rest of the page */}
      {hoverDatum !== null && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute z-10 min-w-32 -translate-x-1/2 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-2 shadow-lg"
          style={{ left: `${((PAD_L + hoverIdx * slotW + slotW / 2) / W) * 100}%`, top: 0 }}
          aria-hidden
        >
          <p className="text-xs font-semibold text-charcoal">{shownLabels[hoverIdx]}</p>
          <ul className="mt-1 space-y-0.5">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-2 text-xs whitespace-nowrap">
                <span aria-hidden className="size-2 shrink-0 rounded-sm" style={{ background: s.color }} />
                {series.length > 1 && <span className="text-neutral-500">{s.label}</span>}
                <span className="ml-auto font-semibold tabular-nums text-charcoal">{valueFormat(hoverDatum.values[s.key] ?? 0)}</span>
              </li>
            ))}
          </ul>
          {stacked && series.length > 1 && (
            <p className="mt-1 border-t border-[var(--color-warm-border)] pt-1 text-xs text-neutral-500">
              Total <span className="font-semibold tabular-nums text-charcoal">{valueFormat(totals[hoverIdx])}</span>
            </p>
          )}
        </div>
      )}

      {/* Legend — present whenever identity can't come from the title alone */}
      {series.length > 1 && (
        // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1" role="list">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-xs">
              <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} />
              <span className="font-medium text-charcoal">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
