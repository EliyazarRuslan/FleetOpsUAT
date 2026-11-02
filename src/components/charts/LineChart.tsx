'use client';

import { useState } from 'react';
import { CHART, CHART_LAYOUT, CHART_TEXT_MIN } from './chart-tokens';
import { CspDiv, CspSvg } from '@/components/security/Csp';


// Static grid fractions — hoisted so they aren't reallocated every render.
const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];

// Approximate advance width of the 12px axis-label font, in viewBox units.
const CHAR_W = 6.6;


// Pure — hoisted to module scope so it isn't rebuilt every render. Locale and
// timeZone pinned so server (UTC) and client render identically (SGT).
function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-SG', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Singapore',
    });
  } catch {
    return iso;
  }
}

export interface LineChartProps {
  points: { date: string; count: number }[];
  height?: number;
  label?: string;
  valueSuffix?: string;
  /** Formats the tooltip figure. Falls back to the raw count + valueSuffix. */
  valueFormat?: (value: number) => string;
  /** Compact reading for the axis ticks. Defaults to a rounded integer. */
  axisFormat?: (value: number) => string;
  /** Overrides the x-label rendering — pass identity when x isn't a date. */
  formatLabel?: (raw: string) => string;
  /** Series color. Defaults to the brand gold used across the dashboards. */
  color?: string;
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

// ── Line chart — time series with hover tooltip + area fill ───────────────
// Extracted verbatim from analytics/page.tsx, generalized: configurable height,
// aria-label prefix, and value-unit suffix. Default behavior matches the
// original "jobs created / 30 days" chart exactly.
export default function LineChart({
  points,
  height = 180,
  label = 'Jobs created over last 30 days',
  valueSuffix = 'jobs',
  valueFormat,
  axisFormat,
  formatLabel = fmtDate,
  color = CHART.primary,
  fill = false,
  viewWidth,
}: LineChartProps) {
  const { H, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const W = viewWidth ?? CHART_LAYOUT.W;
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return <CspDiv className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</CspDiv>;

  // Tooltip reads through valueFormat when given, else the original
  // "<count> <suffix>" form. Ticks fall back to a rounded integer.
  const readValue = (value: number) => (valueFormat ? valueFormat(value) : `${value} ${valueSuffix}`);
  const readTick = (value: number) => (axisFormat ? axisFormat(value) : String(Math.round(value)));

  const max = Math.max(...points.map((p) => p.count), 1);
  const niceMax = Math.ceil(max / 5) * 5 || 5;

  // Left gutter grows with the widest tick label so a formatted money value
  // can't be clipped.
  const tickLabels = GRID_LINES.map((g) => readTick(niceMax * (1 - g)));
  const PAD_L = Math.max(CHART_LAYOUT.PAD_L, Math.max(...tickLabels.map((l) => l.length)) * CHAR_W + 8);

  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const x = (i: number) => PAD_L + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (v / niceMax) * innerH;

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.count)}`).join(' ');
  const area = `${path} L${x(points.length - 1)},${PAD_T + innerH} L${x(0)},${PAD_T + innerH} Z`;

  const gridLines = GRID_LINES;
  const xTicks = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((n, i, a) => a.indexOf(n) === i);

  const totalCount = points.reduce((s, p) => s + p.count, 0);
  const peakIdx = points.reduce((bestI, p, i, arr) => (p.count > arr[bestI].count ? i : bestI), 0);
  const peak = points[peakIdx].count;
  const peakDay = formatLabel(points[peakIdx].date);
  const lineAriaLabel = `${label}, total ${totalCount}, peak ${peak} on ${peakDay}`;

  return (
    <CspSvg viewBox={`0 0 ${W} ${H}`} className={fill ? 'h-auto w-full' : 'w-full'} style={fill ? undefined : { height }} role="img" aria-label={lineAriaLabel}>
      {/* Horizontal grid */}
      {gridLines.map((g, gi) => (
        <g key={g}>
          <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
          <text x={PAD_L - 6} y={PAD_T + innerH * g + 3} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{tickLabels[gi]}</text>
        </g>
      ))}
      {/* Area fill */}
      <path d={area} fill={color} opacity={0.08} />
      {/* Line */}
      <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {/* Points */}
      {points.map((p, i) => (
        <circle key={p.date} cx={x(i)} cy={y(p.count)} r={hover === i ? 4 : 2.5} fill={color}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
          className="csp-static-e3c140ab6751" />
      ))}
      {/* X labels */}
      {xTicks.map((tickIdx) => (
        <text
          key={points[tickIdx].date}
          x={x(tickIdx)}
          y={H - 6}
          fontSize={CHART_TEXT_MIN}
          fill={CHART.text}
          textAnchor={tickIdx === 0 ? 'start' : tickIdx === points.length - 1 ? 'end' : 'middle'}
        >
          {formatLabel(points[tickIdx].date)}
        </text>
      ))}
      {/* Hover tip — width tracks the longest line and clamps inside the plot
          so a formatted money figure can't spill past the edge. */}
      {hover !== null && (() => {
        const dateText = formatLabel(points[hover].date);
        const valueText = readValue(points[hover].count);
        const tipW = Math.max(96, Math.max(dateText.length, valueText.length) * 7 + 16);
        const cx = Math.min(Math.max(x(hover), PAD_L + tipW / 2), W - PAD_R - tipW / 2);
        return (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD_T} y2={PAD_T + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
            <rect x={cx - tipW / 2} y={y(points[hover].count) - 40} width={tipW} height={32} rx={4} fill={CHART.charcoal} />
            <text x={cx} y={y(points[hover].count) - 24} fontSize={CHART_TEXT_MIN} fill={CHART.onCharcoal} textAnchor="middle" fontWeight={600}>{dateText}</text>
            <text x={cx} y={y(points[hover].count) - 11} fontSize={CHART_TEXT_MIN} fill={CHART.onCharcoal} textAnchor="middle" fontWeight={700}>{valueText}</text>
          </g>
        );
      })()}
    </CspSvg>
  );
}
