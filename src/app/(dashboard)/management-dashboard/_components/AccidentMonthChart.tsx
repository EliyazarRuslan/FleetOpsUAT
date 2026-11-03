'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the band's primary content, same as the other dashboard charts
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import EmptyState from '@/components/ui/EmptyState';
import {
  CHART_CURSOR, CHART_GRID_STROKE, CHART_MARGIN, CHART_TICK, ChartLegend, ChartTooltip, hasChartData, integerAxis,
  type ChartSeries,
} from '@/components/charts';

interface AccidentMonthChartProps {
  rows: ReadonlyArray<{ label: string }>;
  series: readonly ChartSeries[];
  /** Column holding each month's total (drives the empty state and the axis). */
  totalKey: string;
  ariaLabel: string;
  emptyTitle: string;
  format?: (value: number) => string;
  axisFormat?: (value: number) => string;
  /** Whole-number axis (counts); money axes let recharts choose. */
  integer?: boolean;
}

/** Months across, one stacked column per month — severity or claim-type split. */
export default function AccidentMonthChart({
  rows, series, totalKey, ariaLabel, emptyTitle, format, axisFormat, integer = false,
}: AccidentMonthChartProps) {
  if (!hasChartData(rows, [totalKey])) return <EmptyState compact bare title={emptyTitle} />;
  const totalOf = (r: { label: string }): number => Number((r as Record<string, unknown>)[totalKey]) || 0;
  const axis = integer ? integerAxis(Math.max(...rows.map(totalOf))) : null;

  return (
    <figure role="img" aria-label={ariaLabel} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={[...rows]} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey="label" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis
            tick={CHART_TICK}
            tickLine={false}
            axisLine={false}
            width={48}
            allowDecimals={!integer}
            tickFormatter={axisFormat}
            {...(axis ? { domain: [0, axis.max], ticks: axis.ticks } : {})}
          />
          <Tooltip content={<ChartTooltip series={series} stacked format={format} />} cursor={CHART_CURSOR} />
          {series.map((s, index) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="month" fill={s.color} maxBarSize={44} radius={index === series.length - 1 ? [4, 4, 0, 0] : undefined} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <ChartLegend series={series} stacked />
    </figure>
  );
}
