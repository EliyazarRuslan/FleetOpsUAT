'use client';

import { useState } from 'react';
import { CHART, CHART_TEXT_MIN } from './chart-tokens';
import { CspDiv } from '@/components/security/Csp';
import { barPath, computeColumnLayout, DEFAULT_W, PAD_R, PAD_T } from './columnChartLayout';
import { PeakLabel } from './ColumnChartParts';
import { hasChartData } from './theme';
import ChartEmpty from './ChartEmpty';
import ChartLegend from './ChartLegend';
import ChartTooltip from './ChartTooltip';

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

  if (series.length === 0 || !hasChartData(data.map((d) => d.values), series.map((s) => s.key))) {
    return <ChartEmpty height={height} />;
  }

  const layout = computeColumnLayout({ data, series, stacked, height, viewWidth, tick, valueFormat, measureLabel, formatLabel });
  const { W, H, padL, innerH, slotW, ticks, marks, shownLabels, labelEvery, truncate, ariaLabel } = layout;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {/* Recessive grid + value ticks */}
        {ticks.map((t) => (
          <g key={t.value}>
            <line x1={padL} x2={W - PAD_R} y1={t.y} y2={t.y} stroke={CHART.grid} strokeWidth={1} />
            <text x={padL - 6} y={t.y + 4} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">
              {t.label}
            </text>
          </g>
        ))}

        {/* Hover band behind the marks — a hit target wider than any bar */}
        {data.map((datum, di) => (
          <rect
            key={`slot-${datum.label}`}
            x={padL + di * slotW}
            y={PAD_T}
            width={slotW}
            height={innerH}
            fill={hover === di ? CHART.charcoal : 'transparent'}
            opacity={hover === di ? 0.04 : 1}
            onMouseEnter={() => setHover(di)}
            onMouseLeave={() => setHover(null)}
            className="csp-static-9463ff4798ce"
          />
        ))}

        {/* Marks */}
        {marks.map((mark) => (
          <path
            key={mark.id}
            d={mark.rounded ? barPath(mark.x, mark.y, mark.w, mark.h) : `M${mark.x},${mark.y} h${mark.w} v${mark.h} h${-mark.w} Z`}
            fill={mark.color}
            opacity={hover === null || hover === mark.di ? 1 : 0.4}
            className="csp-static-6bc86123992e"
          />
        ))}

        {hover === null && <PeakLabel layout={layout} valueFormat={valueFormat} />}

        {/* Category labels */}
        {data.map((datum, di) =>
          di % labelEvery === 0 ? (
            <text
              key={`x-${datum.label}`}
              x={padL + di * slotW + slotW / 2}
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

      {hover !== null && data[hover] && (
        <CspDiv aria-hidden className="pointer-events-none absolute top-0 z-10 -translate-x-1/2" style={{ left: `${Math.min(85, Math.max(15, ((padL + hover * slotW + slotW / 2) / W) * 100))}%` }}>
          <ChartTooltip series={series} stacked={stacked} active label={layout.shownLabels[hover]} format={valueFormat}
            payload={[{ dataKey: series[0].key, value: data[hover].values[series[0].key], payload: data[hover].values }]} />
        </CspDiv>
      )}

      {series.length > 1 && <ChartLegend series={series} stacked={stacked} />}
    </div>
  );
}
