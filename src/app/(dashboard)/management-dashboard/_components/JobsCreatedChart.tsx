'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band; lazy loading would only add a skeleton flash
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import EmptyState from '@/components/ui/EmptyState';
import { CAT_PALETTE, CHART_CURSOR, CHART_GRID_STROKE, CHART_MARGIN, CHART_TICK, ChartLegend, ChartTooltip, hasChartData } from '@/components/charts';
import type { JobsBucket } from '@/lib/managementDashboard/types';
import { createdAria } from '../_lib/dailyJobs.helpers';
import { createdDetails } from '../_lib/tooltipDetails';

// Category colour is load-bearing across the whole dashboard: Detailing blue,
// Recovery burnt orange, same slots everywhere (see chart-tokens CAT_PALETTE).
const BARS = [
  { key: 'createdDetailing', label: 'Detailing', color: CAT_PALETTE[1] },
  { key: 'createdRecovery', label: 'Recovery', color: CAT_PALETTE[0] },
] as const;

const totalLabel = (value: React.ReactNode) => (Number(value) ? String(value) : '');

/**
 * Jobs created per period, stacked Detailing / Recovery, with the period total
 * above each bar (dropped when the bars get too narrow to carry it). Axis text
 * inherits `currentColor`, so the kiosk theme flips it to white.
 */
export default function JobsCreatedChart({ buckets }: { buckets: JobsBucket[] }) {
  if (!hasChartData(buckets, ['created'])) return <EmptyState compact bare title="No jobs in this window" />;
  const dense = buckets.length > 16;

  return (
    <figure role="img" aria-label={createdAria(buckets)} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={buckets} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey="label" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} width={36} />
          <Tooltip content={<ChartTooltip series={BARS} stacked details={createdDetails} />} cursor={CHART_CURSOR} />
          {BARS.map((bar, index) => (
            <Bar key={bar.key} dataKey={bar.key} name={bar.label} stackId="created" fill={bar.color} maxBarSize={40} radius={index === BARS.length - 1 ? [4, 4, 0, 0] : undefined}>
              {index === BARS.length - 1 && !dense && (
                <LabelList dataKey="created" position="top" fontSize={12} fontWeight={600} fill="currentColor" formatter={totalLabel} />
              )}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
      <ChartLegend series={BARS} stacked />
    </figure>
  );
}
