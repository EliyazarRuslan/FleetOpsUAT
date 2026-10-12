'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band; lazy loading would only add a skeleton flash
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import EmptyState from '@/components/ui/EmptyState';
import { CHART } from '@/components/charts';
import type { JobsBucket } from '@/lib/managementDashboard/types';
import { hasRates, overviewRows, ratesAria } from '../_lib/dailyJobs.helpers';
import { pct } from '../_lib/format';
import ChartTooltip from './ChartTooltip';

const LINES = [
  { key: 'completionPct', label: 'Jobs closed %', color: CHART.emerald },
  { key: 'cancelledPct', label: 'Cancelled %', color: CHART.neutral },
  { key: 'failedPct', label: 'Failed %', color: CHART.red },
] as const;

const TICK = { fill: 'currentColor', fontSize: 12 };
const tickPct = (value: number) => `${value}%`;
const readPct = (value: number) => pct(value);

/** Completion, cancelled and failed rates per period on a 0–100 % axis. */
export default function OutcomeRatesChart({ buckets }: { buckets: JobsBucket[] }) {
  if (!hasRates(buckets)) return <EmptyState compact bare title="No jobs in this window" description="Rates appear once jobs are created" />;

  return (
    <figure role="img" aria-label={ratesAria(buckets)} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={overviewRows(buckets)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-neutral-200)" />
          <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: 'var(--color-neutral-200)' }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis domain={[0, 100]} tickFormatter={tickPct} tick={TICK} tickLine={false} axisLine={false} width={44} />
          <Tooltip content={<ChartTooltip format={readPct} />} />
          <Legend wrapperStyle={{ fontSize: 12 }} iconSize={10} />
          {LINES.map((line) => (
            <Line key={line.key} type="linear" connectNulls dataKey={line.key} name={line.label} stroke={line.color} strokeWidth={2} dot={{ r: 2, strokeWidth: 0, fill: line.color }} activeDot={{ r: 4 }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
