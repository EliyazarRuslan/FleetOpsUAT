'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  LineChart, Line, XAxis, YAxis, Tooltip, Legend,
} from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CHART } from '@/components/charts/chart-tokens';
import { CspDiv } from '@/components/security/Csp';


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
    return <CspDiv className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No snapshots yet</CspDiv>;
  }

  return (
    <figure role="img" aria-label="Utilization rate trend: MX only versus combined with FleetOps replacements">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={points} margin={{ left: 0, right: 20, top: 8 }}>
          <XAxis
            dataKey="date"
            tick={{ fontSize: 10, fill: CHART.text }}
            tickFormatter={(d: string) => new Date(d).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}
          />
          <YAxis tick={{ fontSize: 10, fill: CHART.text }} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} />
          <Tooltip formatter={(v) => `${v ?? 0}%`} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          <Line type="monotone" dataKey="mxRate" name="MX only" stroke={CHART.neutral} strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="combinedRate" name="Combined (MX + FleetOps)" stroke={CHART.primary} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
