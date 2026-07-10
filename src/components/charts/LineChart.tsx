'use client';

import { useState } from 'react';
import { CHART, CHART_LAYOUT, CHART_TEXT_MIN } from './chart-tokens';

// Static grid fractions — hoisted so they aren't reallocated every render.
const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];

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
}

// ── Line chart — time series with hover tooltip + area fill ───────────────
// Extracted verbatim from analytics/page.tsx, generalized: configurable height,
// aria-label prefix, and value-unit suffix. Default behavior matches the
// original "jobs created / 30 days" chart exactly.
export default function LineChart({ points, height = 180, label = 'Jobs created over last 30 days', valueSuffix = 'jobs' }: LineChartProps) {
  const { W, H, PAD_L, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return <div className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</div>;

  const max = Math.max(...points.map((p) => p.count), 1);
  const niceMax = Math.ceil(max / 5) * 5 || 5;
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
  const peakDay = fmtDate(points[peakIdx].date);
  const lineAriaLabel = `${label}, total ${totalCount}, peak ${peak} on ${peakDay}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} role="img" aria-label={lineAriaLabel}>
      {/* Horizontal grid */}
      {gridLines.map((g) => (
        <g key={g}>
          <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
          <text x={PAD_L - 6} y={PAD_T + innerH * g + 3} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{Math.round(niceMax * (1 - g))}</text>
        </g>
      ))}
      {/* Area fill */}
      <path d={area} fill={CHART.primary} opacity={0.08} />
      {/* Line */}
      <path d={path} fill="none" stroke={CHART.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {/* Points */}
      {points.map((p, i) => (
        <circle key={p.date} cx={x(i)} cy={y(p.count)} r={hover === i ? 4 : 2.5} fill={CHART.primary}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
          style={{ cursor: 'pointer', transition: 'r .12s' }} />
      ))}
      {/* X labels */}
      {xTicks.map((tickIdx) => (
        <text key={points[tickIdx].date} x={x(tickIdx)} y={H - 6} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="middle">{fmtDate(points[tickIdx].date)}</text>
      ))}
      {/* Hover tip */}
      {hover !== null && (
        <g>
          <line x1={x(hover)} x2={x(hover)} y1={PAD_T} y2={PAD_T + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
          <rect x={x(hover) - 48} y={y(points[hover].count) - 40} width={96} height={32} rx={4} fill={CHART.charcoal} />
          <text x={x(hover)} y={y(points[hover].count) - 24} fontSize={CHART_TEXT_MIN} fill="#fff" textAnchor="middle" fontWeight={600}>{fmtDate(points[hover].date)}</text>
          <text x={x(hover)} y={y(points[hover].count) - 11} fontSize={CHART_TEXT_MIN} fill="#fff" textAnchor="middle" fontWeight={700}>{points[hover].count} {valueSuffix}</text>
        </g>
      )}
    </svg>
  );
}
