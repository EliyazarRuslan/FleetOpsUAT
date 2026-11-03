'use client';

import { useState } from 'react';
import { CspDiv, CspSvg } from '@/components/security/Csp';
import { CHART, CHART_LAYOUT, CHART_TEXT_MIN, formatChartDate } from './chart-tokens';
import { computeLineLayout, type LinePoint } from './lineChartLayout';
import { hasChartData } from './theme';
import ChartEmpty from './ChartEmpty';
import ChartTooltip from './ChartTooltip';

export interface LineChartProps {
  /** One point per period; `count: null` marks a period with no data (drawn as a gap). */
  points: LinePoint[];
  height?: number;
  label?: string;
  valueSuffix?: string;
  /** Names the series in the tooltip. Defaults to the value suffix, capitalised. */
  seriesLabel?: string;
  /** Formats the tooltip figure. Falls back to the raw count + valueSuffix. */
  valueFormat?: (value: number) => string;
  /** Compact reading for the axis ticks. Defaults to the whole number. */
  axisFormat?: (value: number) => string;
  /** Overrides the x-label rendering — pass identity when x isn't a date. */
  formatLabel?: (raw: string) => string;
  /** Series color. Defaults to the brand gold used across the dashboards. */
  color?: string;
  /**
   * Scale to the container's full width, keeping the viewBox aspect, instead of
   * sitting at a fixed pixel height. Wide dashboard cards want this on.
   */
  fill?: boolean;
  /** viewBox width, i.e. the aspect ratio when `fill` is on. */
  viewWidth?: number;
  /** Extra tooltip lines for the hovered point (by index), e.g. the counts behind a rate. */
  details?: (index: number) => ReadonlyArray<{ label: string; value: string }>;
}

function summary(points: readonly LinePoint[], label: string, formatLabel: (raw: string) => string): string {
  const known = points.filter((p): p is { date: string; count: number } => p.count !== null);
  const total = known.reduce((s, p) => s + p.count, 0);
  const peak = known.reduce((best, p) => (p.count > best.count ? p : best), known[0]);
  return `${label}, total ${total}, peak ${peak.count} on ${formatLabel(peak.date)}`;
}

/**
 * Single-series time line with whole-number ticks, gaps for no-data periods
 * and the shared hover tooltip. Use for one measure over time; use AreaTrend
 * for a stacked breakdown.
 */
export default function LineChart({
  points,
  height = 180,
  label = 'Jobs created over last 30 days',
  valueSuffix = 'jobs',
  seriesLabel,
  valueFormat,
  axisFormat,
  formatLabel = formatChartDate,
  color = CHART.primary,
  fill = false,
  viewWidth,
  details,
}: LineChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  if (!hasChartData(points, ['count'])) return <ChartEmpty height={height} />;

  const readValue = valueFormat ?? ((value: number) => `${value} ${valueSuffix}`);
  const layout = computeLineLayout(points, viewWidth, axisFormat ?? String);
  const { W, H, padL, innerW, innerH, ticks, x, y, path, areas, xTicks } = layout;
  const slotW = innerW / Math.max(points.length, 1);
  const series = [{ key: 'count', label: seriesLabel ?? valueSuffix.charAt(0).toUpperCase() + valueSuffix.slice(1), color }];
  const hovered = hover === null ? undefined : points[hover];

  return (
    <div className="relative">
      <CspSvg viewBox={`0 0 ${W} ${H}`} className={fill ? 'h-auto w-full' : 'w-full'} style={fill ? undefined : { height }} role="img" aria-label={summary(points, label, formatLabel)}>
        {ticks.map((t) => (
          <g key={t.value}>
            <line x1={padL} x2={W - CHART_LAYOUT.PAD_R} y1={t.y} y2={t.y} stroke={CHART.grid} strokeWidth={1} />
            <text x={padL - 6} y={t.y + 4} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{t.label}</text>
          </g>
        ))}
        {areas.map((d) => <path key={d} d={d} fill={color} opacity={0.08} />)}
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (p.count === null ? null : (
          <circle key={p.date} cx={x(i)} cy={y(p.count)} r={hover === i ? 4 : 2.5} fill={color} className="pointer-events-none" />
        )))}
        {xTicks.map((tickIdx) => (
          <text key={points[tickIdx].date} x={x(tickIdx)} y={H - 6} fontSize={CHART_TEXT_MIN} fill={CHART.text}
            textAnchor={tickIdx === 0 ? 'start' : tickIdx === points.length - 1 ? 'end' : 'middle'}>
            {formatLabel(points[tickIdx].date)}
          </text>
        ))}
        {points.map((p, i) => (
          <rect key={`hit-${p.date}`} x={x(i) - slotW / 2} y={0} width={slotW} height={innerH + CHART_LAYOUT.PAD_T} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={CHART_LAYOUT.PAD_T} y2={CHART_LAYOUT.PAD_T + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
        )}
      </CspSvg>
      {hovered && hover !== null && (
        <CspDiv aria-hidden className="pointer-events-none absolute top-0 z-10 -translate-x-1/2" style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}>
          <ChartTooltip series={series} active label={formatLabel(hovered.date)} format={readValue}
            details={details ? () => details(hover) : undefined}
            payload={[{ dataKey: 'count', value: hovered.count, payload: { count: hovered.count } }]} />
        </CspDiv>
      )}
    </div>
  );
}
