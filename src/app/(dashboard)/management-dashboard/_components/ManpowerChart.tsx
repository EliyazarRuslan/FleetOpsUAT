'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band
import { Bar, CartesianGrid, ComposedChart, LabelList, Legend, Line, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CHART } from '@/components/charts';
import type { ManpowerPoint } from '@/lib/managementDashboard/types';

const countLabel = (value: React.ReactNode) => (Number(value) ? String(value) : '');
const avgLabel = (value: React.ReactNode) => {
  const n = Number(value);
  return n ? n.toFixed(1) : '';
};

/** Spoken summary so the figure says something useful. */
function ariaFor(points: readonly ManpowerPoint[]): string {
  if (points.length === 0) return 'Manpower versus productivity: no data';
  const peak = points.reduce((best, point) => (point.jobs > best.jobs ? point : best), points[0]);
  const avg = points.reduce((total, point) => total + point.avgPerCce, 0) / points.length;
  return `Manpower versus productivity across ${points.length} periods; busiest ${peak.label} with ${peak.activeCce} CCE raising ${peak.jobs} jobs; mean ${avg.toFixed(1)} jobs per active CCE.`;
}

/**
 * Active headcount as bars against jobs-per-head as a line — the question is
 * always "did output move because more people worked, or because the same
 * people did more?".
 */
export default function ManpowerChart({ points }: { points: ManpowerPoint[] }) {
  const dense = points.length > 12;

  if (points.length === 0) return <p className="py-16 text-center text-xs text-neutral-400">No activity in this window</p>;

  return (
    <figure role="img" aria-label={ariaFor(points)} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={points} margin={{ top: 26, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-neutral-200)" />
          <XAxis dataKey="label" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'var(--color-neutral-200)' }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis yAxisId="people" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
          <YAxis yAxisId="avg" orientation="right" tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} width={36} />
          <Tooltip cursor={{ fill: 'rgba(28,28,30,0.04)' }} contentStyle={{ fontSize: 11, borderRadius: 12, border: '1px solid var(--color-warm-border)' }} />
          <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
          <Bar yAxisId="people" dataKey="activeCce" name="Active CCE" fill={CHART.sky} maxBarSize={40} radius={[4, 4, 0, 0]}>
            <LabelList dataKey="activeCce" position="top" fontSize={11} fontWeight={600} fill="currentColor" formatter={countLabel} />
          </Bar>
          <Line yAxisId="avg" type="monotone" dataKey="avgPerCce" name="Jobs per CCE" stroke={CHART.primaryLight} strokeWidth={2.5} dot={{ r: 2, strokeWidth: 0, fill: CHART.primaryLight }} activeDot={{ r: 4 }}>
            {!dense && <LabelList dataKey="avgPerCce" position="top" fontSize={10} fontWeight={600} fill={CHART.primary} formatter={avgLabel} />}
          </Line>
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}
