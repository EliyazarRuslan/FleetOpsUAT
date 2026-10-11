'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { CHART, CHART_TEXT_MIN } from '@/components/charts/chart-tokens';
import EmptyState from '@/components/ui/EmptyState';
import { fmtDate } from '@/lib/format/date';

export interface TrendPoint {
  date: string;
  mxRate: number;
  combinedRate: number;
}

/**
 * MX-only vs combined utilization rate over time. Two series on ONE percent
 * axis (same unit), fixed 0-100 domain so day-to-day movement reads honestly.
 */
export default function UtilizationTrend({ points, height = 240 }: { points: TrendPoint[]; height?: number }) {
  if (points.length === 0) {
    return <EmptyState compact bare title="No snapshots yet" description="The first point appears after the nightly 23:50 snapshot." />;
  }

  return (
    <figure role="img" aria-label="Utilization rate trend: MX only versus combined with FleetOps replacements">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={points} margin={{ left: 0, right: 20, top: 8 }}>
          <XAxis
            dataKey="date"
            tick={{ fontSize: CHART_TEXT_MIN }}
            minTickGap={32}
            tickFormatter={(d: string) => fmtDate(d, d)}
          />
          <YAxis tick={{ fontSize: CHART_TEXT_MIN }} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} />
          <Tooltip formatter={(v) => `${v ?? 0}%`} labelFormatter={(d) => fmtDate(String(d), String(d))} />
          <Legend wrapperStyle={{ fontSize: CHART_TEXT_MIN }} />
          <Line type="monotone" dataKey="mxRate" name="MX only" stroke={CHART.neutral} strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="combinedRate" name="Combined (MX + FleetOps)" stroke={CHART.primary} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
