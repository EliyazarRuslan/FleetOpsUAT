'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band; lazy loading would only add a skeleton flash
import { Bar, CartesianGrid, ComposedChart, LabelList, Legend, Line, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CAT_PALETTE, CHART } from '@/components/charts';
import type { JobsBucket } from '@/lib/managementDashboard/types';
import { overviewAria, overviewRows } from '../_lib/dailyJobs.helpers';
import { CspSpan } from '@/components/security/Csp';


// Category colour is load-bearing across the whole dashboard: Detailing blue,
// Recovery burnt orange, same slots everywhere (see chart-tokens CAT_PALETTE).
const BARS = [
  { key: 'createdDetailing', label: 'Detailing', color: CAT_PALETTE[1] },
  { key: 'createdRecovery', label: 'Recovery', color: CAT_PALETTE[0] },
] as const;

const PCT_LINES = [
  { key: 'completionPct', label: 'Completion %', color: CHART.emerald },
  { key: 'failedPct', label: 'Failed %', color: CHART.red },
  { key: 'cancelledPct', label: 'Cancelled %', color: CHART.neutral },
] as const;

const countLabel = (value: React.ReactNode) => (Number(value) ? String(value) : '');
const pctLabel = (value: React.ReactNode) => {
  const n = Number(value);
  return n ? `${n.toFixed(1)}%` : '';
};

interface TipEntry { name?: string; value?: number | string; color?: string; dataKey?: string | number }

/** Tooltip card — counts on the left, percentages underneath. */
function OverviewTooltip({ active, payload, label }: { active?: boolean; payload?: TipEntry[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="card px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 font-semibold text-charcoal">{label}</p>
      <ul className="space-y-0.5">
        {payload.map((entry) => (
          <li key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-neutral-500">
              <CspSpan className="size-2 rounded-full" style={{ background: entry.color }} aria-hidden />
              {entry.name}
            </span>
            <span className="font-semibold tabular-nums text-charcoal">
              {String(entry.dataKey).endsWith('Pct') ? `${Number(entry.value).toFixed(1)}%` : entry.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The "TV screen" chart management asked for: stacked created-job bars carrying
 * their total, with completion / failed / cancelled percentages riding a right
 * axis as labelled lines. Axis and label text inherit `currentColor` from the
 * wrapper so the kiosk theme flips them to white without touching this file.
 */
export default function PerformanceOverviewChart({ buckets }: { buckets: JobsBucket[] }) {
  const dense = buckets.length > 12;

  if (buckets.length === 0) {
    return <p className="py-16 text-center text-xs text-neutral-400">No jobs in this window</p>;
  }

  return (
    <figure role="img" aria-label={overviewAria(buckets)} className="text-neutral-500">
      <figcaption className="mb-2 flex flex-wrap justify-between gap-2 text-xs">
        <span>Bars · Jobs created (left axis)</span>
        <span>Lines · Outcome rates (right axis, %)</span>
      </figcaption>
      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart data={overviewRows(buckets)} margin={{ top: 28, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-neutral-200)" />
          <XAxis dataKey="label" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'var(--color-neutral-200)' }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis yAxisId="count" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={36} />
          <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} unit="%" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip content={<OverviewTooltip />} cursor={{ fill: 'rgba(28,28,30,0.04)' }} />
          <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
          {BARS.map((bar, index) => (
            <Bar key={bar.key} yAxisId="count" dataKey={bar.key} name={bar.label} stackId="created" fill={bar.color} maxBarSize={40} radius={index === BARS.length - 1 ? [4, 4, 0, 0] : undefined}>
              {index === BARS.length - 1 && (
                <LabelList dataKey="created" position="top" fontSize={11} fontWeight={600} fill="currentColor" formatter={countLabel} />
              )}
            </Bar>
          ))}
          {PCT_LINES.map((line) => (
            <Line key={line.key} yAxisId="pct" type="linear" connectNulls dataKey={line.key} name={line.label} stroke={line.color} strokeWidth={2} dot={{ r: 2, strokeWidth: 0, fill: line.color }} activeDot={{ r: 4 }}>
              {!dense && <LabelList dataKey={line.key} position="top" fontSize={10} fontWeight={600} fill={line.color} formatter={pctLabel} />}
            </Line>
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}
