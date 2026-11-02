'use client';

import { useState } from 'react';
import { CHART, CHART_LAYOUT, CHART_TEXT_MIN } from './chart-tokens';
import { CspDiv, CspSpan, CspSvg } from '@/components/security/Csp';


// Static grid fractions — hoisted so they aren't reallocated every render.
const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];

// Approximate advance width of the 12px axis-label font, in viewBox units.
const CHAR_W = 6.6;


export interface AreaTrendSeries {
  date: string;
  values: Record<string, number>;
}

export interface AreaTrendKey {
  key: string;
  label: string;
  color: string;
}

export interface AreaTrendProps {
  series: AreaTrendSeries[];
  keys: AreaTrendKey[];
  period: 'day' | 'week' | 'month';
  height?: number;
  /** Formats the legend readout figures. Defaults to the raw number. */
  valueFormat?: (value: number) => string;
  /** Compact reading for the axis ticks. Defaults to a rounded integer. */
  axisFormat?: (value: number) => string;
  /** Overrides x-label rendering — pass identity when x isn't a date. */
  formatLabel?: (raw: string) => string;
  /**
   * Scale to the container's full width, keeping the viewBox aspect, instead of
   * sitting at a fixed pixel height. A fixed height letterboxes the plot in a
   * card wider than the viewBox; wide dashboard cards want this on.
   */
  fill?: boolean;
  /**
   * viewBox width, i.e. the aspect ratio when `fill` is on. A full-row card
   * wants a wider box; otherwise the plot is magnified rather than widened.
   */
  viewWidth?: number;
}

// ── Area trend — multi-series stacked area ────────────────────────────────
// New chart matching LineChart's token/grid/hover/empty-state style. Stacks
// each key bottom-to-top per datum; hover surfaces a per-period breakdown.
export default function AreaTrend({
  series,
  keys,
  period,
  height = 180,
  valueFormat,
  axisFormat,
  formatLabel,
  fill = false,
  viewWidth,
}: AreaTrendProps) {
  const { H, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const W = viewWidth ?? CHART_LAYOUT.W;
  const [hover, setHover] = useState<number | null>(null);
  const readValue = (value: number) => (valueFormat ? valueFormat(value) : String(value));
  const readTick = (value: number) => (axisFormat ? axisFormat(value) : String(Math.round(value)));

  if (series.length === 0 || keys.length === 0) {
    return <CspDiv className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</CspDiv>;
  }

  // Stacked total per datum drives the Y scale.
  const totals = series.map((s) => keys.reduce((sum, k) => sum + (s.values[k.key] ?? 0), 0));
  const max = Math.max(...totals, 1);
  const niceMax = Math.ceil(max / 5) * 5 || 5;

  // Left gutter grows with the widest tick label so a formatted money value
  // can't be clipped.
  const tickLabels = GRID_LINES.map((g) => readTick(niceMax * (1 - g)));
  const PAD_L = Math.max(CHART_LAYOUT.PAD_L, Math.max(...tickLabels.map((l) => l.length)) * CHAR_W + 8);

  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const x = (i: number) => PAD_L + (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (v / niceMax) * innerH;

  // Build a band per key: top edge = running cumulative, bottom edge = prior
  // cumulative. Cumulative offsets are computed immutably per datum.
  const cumulativeBelow = (datumIdx: number, keyIdx: number): number => {
    let acc = 0;
    for (let k = 0; k < keyIdx; k++) acc += series[datumIdx].values[keys[k].key] ?? 0;
    return acc;
  };

  const bands = keys.map((k, ki) => {
    const top = series.map((s, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(cumulativeBelow(i, ki) + (s.values[k.key] ?? 0))}`).join(' ');
    const bottomPts = series
      .map((_, i) => {
        const idx = series.length - 1 - i;
        return `L${x(idx)},${y(cumulativeBelow(idx, ki))}`;
      })
      .join(' ');
    return { key: k.key, color: k.color, d: `${top} ${bottomPts} Z` };
  });

  const gridLines = GRID_LINES;
  const xTicks = [0, Math.floor((series.length - 1) / 2), series.length - 1].filter((n, i, a) => a.indexOf(n) === i);

  const fmtDate = (iso: string) => {
    if (formatLabel) return formatLabel(iso);
    try {
      const d = new Date(iso);
      if (period === 'month') return d.toLocaleDateString('en-SG', { month: 'short', year: '2-digit', timeZone: 'Asia/Singapore' });
      return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' });
    } catch { return iso; }
  };

  const grandTotal = totals.reduce((s, v) => s + v, 0);
  const peakIdx = totals.reduce((bestI, v, i, arr) => (v > arr[bestI] ? i : bestI), 0);
  const ariaLabel = `Stacked trend by ${period}, ${keys.map((k) => k.label).join(', ')}, total ${readValue(grandTotal)}, peak ${readValue(totals[peakIdx])} on ${fmtDate(series[peakIdx].date)}`;

  return (
    <div>
      <CspSvg viewBox={`0 0 ${W} ${H}`} className={fill ? 'h-auto w-full' : 'w-full'} style={fill ? undefined : { height }} role="img" aria-label={ariaLabel}>
        {/* Horizontal grid */}
        {gridLines.map((g, gi) => (
          <g key={g}>
            <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
            <text x={PAD_L - 6} y={PAD_T + innerH * g + 3} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{tickLabels[gi]}</text>
          </g>
        ))}
        {/* Stacked bands */}
        {bands.map((b) => (
          <path key={b.key} d={b.d} fill={b.color} opacity={hover === null ? 0.85 : 0.9} stroke={b.color} strokeWidth={1} strokeLinejoin="round" />
        ))}
        {/* X labels */}
        {xTicks.map((tickIdx) => (
          <text
            key={series[tickIdx].date}
            x={x(tickIdx)}
            y={H - 6}
            fontSize={CHART_TEXT_MIN}
            fill={CHART.text}
            textAnchor={tickIdx === 0 ? 'start' : tickIdx === series.length - 1 ? 'end' : 'middle'}
          >
            {fmtDate(series[tickIdx].date)}
          </text>
        ))}
        {/* Hover capture columns + guide */}
        {series.map((s, i) => (
          <rect key={`hit-${s.date}`} x={x(i) - innerW / Math.max(series.length, 1) / 2} y={PAD_T}
            width={innerW / Math.max(series.length, 1)} height={innerH} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className="csp-static-9463ff4798ce" />
        ))}
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={PAD_T} y2={PAD_T + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
        )}
      </CspSvg>

      {/* Legend */}
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1" role="list">
        {keys.map((k) => (
          <li key={k.key} className="flex items-center gap-1.5 text-xs text-neutral-500">
            <CspSpan className="inline-block size-2.5 rounded-sm" style={{ background: k.color }} />
            <span className="font-medium text-charcoal">{k.label}</span>
            {hover !== null && <span className="tabular-nums text-neutral-400">{readValue(series[hover].values[k.key] ?? 0)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
