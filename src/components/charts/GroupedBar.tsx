'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip,
} from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CHART_CURSOR, CHART_GRID_STROKE, CHART_MARGIN, CHART_TICK, hasChartData } from './theme';
import ChartEmpty from './ChartEmpty';
import ChartLegend from './ChartLegend';
import ChartTooltip from './ChartTooltip';

/** Keep every category tick readable at 12px: long names end in an ellipsis (full name in the tooltip). */
const TICK_MAX_CHARS = 12;
function shortTick(value: unknown): string {
  const text = String(value ?? '');
  return text.length > TICK_MAX_CHARS ? `${text.slice(0, TICK_MAX_CHARS - 1)}…` : text;
}

export interface GroupedBarSeries {
  key: string;
  label: string;
  color: string;
}

export interface GroupedBarProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- recharts data rows are caller-defined record shapes
  data: any[];
  xKey: string;
  bars: GroupedBarSeries[];
  height?: number;
  stacked?: boolean;
  /** Formats tooltip values. Defaults to the raw number. */
  valueFormat?: (value: number) => string;
  /** Count axes (the default) tick in whole numbers; pass true for fractional measures. */
  allowDecimals?: boolean;
}

/**
 * Grouped or stacked vertical bars by category (recharts). Use when the x axis
 * is a list of names rather than time. Follows the chart theme: whole-number
 * ticks, shared tooltip with every series and the total, legend in stack order.
 */
export default function GroupedBar({ data, xKey, bars, height = 240, stacked = false, valueFormat, allowDecimals = false }: GroupedBarProps) {
  const ariaLabel = `${stacked ? 'Stacked' : 'Grouped'} bar chart: ${bars.map((b) => b.label).join(', ')}`;

  if (!data || !hasChartData(data, bars.map((b) => b.key))) {
    return <ChartEmpty height={height} />;
  }

  return (
    <figure role="img" className="text-neutral-600" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey={xKey} tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} interval={0} tickFormatter={shortTick} />
          <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={allowDecimals} width={40} />
          <Tooltip cursor={CHART_CURSOR} content={<ChartTooltip series={bars} stacked={stacked} format={valueFormat} />} />
          {bars.map((b) => (
            <Bar
              key={b.key}
              dataKey={b.key}
              name={b.label}
              fill={b.color}
              stackId={stacked ? 'stack' : undefined}
              radius={stacked ? [0, 0, 0, 0] : [4, 4, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <ChartLegend series={bars} stacked={stacked} />
    </figure>
  );
}
