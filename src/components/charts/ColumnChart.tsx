'use client';

import { useState } from 'react';
import { CHART, CHART_TEXT_MIN } from './chart-tokens';
import { barPath, computeColumnLayout, DEFAULT_W, GRID_LINES, PAD_R, PAD_T } from './columnChartLayout';
import { ColumnLegend, ColumnTooltip, PeakLabel } from './ColumnChartParts';
import { CspDiv } from '@/components/security/Csp';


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

  if (data.length === 0 || series.length === 0) {
    return <CspDiv className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</CspDiv>;
  }

  const layout = computeColumnLayout({ data, series, stacked, height, viewWidth, tick, valueFormat, measureLabel, formatLabel });
  const { W, H, padL, innerH, slotW, tickLabels, marks, shownLabels, labelEvery, truncate, ariaLabel } = layout;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {/* Recessive grid + value ticks */}
        {GRID_LINES.map((g, gi) => (
          <g key={g}>
            <line x1={padL} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
            <text x={padL - 6} y={PAD_T + innerH * g + 4} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">
              {tickLabels[gi]}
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

      {hover !== null && (
        <ColumnTooltip layout={layout} hoverIdx={hover} datum={data[hover]} series={series} stacked={stacked} valueFormat={valueFormat} />
      )}

      {series.length > 1 && <ColumnLegend series={series} />}
    </div>
  );
}
