'use client';

import { useState } from 'react';
import { CspDiv, CspSvg } from '@/components/security/Csp';
import { CHART, CHART_TEXT_MIN, formatChartDate, formatChartMonth } from './chart-tokens';
import { computeAreaLayout } from './areaTrendLayout';
import { hasChartData } from './theme';
import ChartEmpty from './ChartEmpty';
import ChartLegend from './ChartLegend';
import ChartTooltip from './ChartTooltip';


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

/**
 * Stacked area over time — use when the parts of a total matter as much as the
 * total. Whole-number ticks, legend in stack order (top first), and a hover
 * tooltip listing every series plus the period total.
 */
export default function AreaTrend({
  series,
  keys,
  period,
  height = 180,
  valueFormat = String,
  axisFormat,
  formatLabel,
  fill = false,
  viewWidth,
}: AreaTrendProps) {
  const [hover, setHover] = useState<number | null>(null);
  const rows = series.map((s) => s.values);
  if (keys.length === 0 || !hasChartData(rows, keys.map((k) => k.key))) return <ChartEmpty height={height} />;

  const fmtDate = formatLabel ?? (period === 'month' ? formatChartMonth : formatChartDate);
  const layout = computeAreaLayout(series, keys, viewWidth, axisFormat ?? String);
  const { W, H, padL, padR, padT, innerH, slotW, ticks, x, bands, xTicks, totals } = layout;
  const peakIdx = totals.reduce((bestI, v, i, arr) => (v > arr[bestI] ? i : bestI), 0);
  const grandTotal = totals.reduce((s, v) => s + v, 0);
  const ariaLabel = `Stacked trend by ${period}, ${keys.map((k) => k.label).join(', ')}, total ${valueFormat(grandTotal)}, peak ${valueFormat(totals[peakIdx])} on ${fmtDate(series[peakIdx].date)}`;
  const hovered = hover === null ? undefined : series[hover];

  return (
    <div className="relative">
      <CspSvg viewBox={`0 0 ${W} ${H}`} className={fill ? 'h-auto w-full' : 'w-full'} style={fill ? undefined : { height }} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t.value}>
            <line x1={padL} x2={W - padR} y1={t.y} y2={t.y} stroke={CHART.grid} strokeWidth={1} />
            <text x={padL - 6} y={t.y + 4} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{t.label}</text>
          </g>
        ))}
        {bands.map((b) => (
          <path key={b.key} d={b.d} fill={b.color} opacity={0.85} stroke={b.color} strokeWidth={1} strokeLinejoin="round" />
        ))}
        {xTicks.map((tickIdx) => (
          <text key={series[tickIdx].date} x={x(tickIdx)} y={H - 6} fontSize={CHART_TEXT_MIN} fill={CHART.text}
            textAnchor={tickIdx === 0 ? 'start' : tickIdx === series.length - 1 ? 'end' : 'middle'}>
            {fmtDate(series[tickIdx].date)}
          </text>
        ))}
        {series.map((s, i) => (
          <rect key={`hit-${s.date}`} x={x(i) - slotW / 2} y={padT} width={slotW} height={innerH} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
        )}
      </CspSvg>
      {hovered && hover !== null && (
        <CspDiv aria-hidden className="pointer-events-none absolute top-0 z-10 -translate-x-1/2" style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}>
          <ChartTooltip series={keys} stacked active label={fmtDate(hovered.date)} format={valueFormat}
            payload={[{ dataKey: keys[0].key, value: hovered.values[keys[0].key], payload: hovered.values }]} />
        </CspDiv>
      )}
      <ChartLegend series={keys} stacked />
    </div>
  );
}
