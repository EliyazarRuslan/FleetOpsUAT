'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, Legend,
} from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CspDiv } from '@/components/security/Csp';
import { CHART } from './chart-tokens';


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
}

// ── Grouped / stacked vertical bars (recharts) ────────────────────────────
// New chart matching FleetDashboard's recharts usage (XAxis/YAxis tick sizes,
// Tooltip, Legend, rounded bar radii). One <Bar> per series; pass stacked to
// share a stackId.
export default function GroupedBar({ data, xKey, bars, height = 240, stacked = false }: GroupedBarProps) {
  const ariaLabel = `Grouped bar chart: ${bars.map((b) => b.label).join(', ')}`;

  if (!data || data.length === 0) {
    return <CspDiv className="flex items-center justify-center text-xs text-neutral-400" style={{ height }}>No data</CspDiv>;
  }

  return (
    <figure role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ left: 0, right: 20 }}>
          <XAxis dataKey={xKey} tick={{ fontSize: 9, fill: CHART.text }} />
          <YAxis tick={{ fontSize: 10, fill: CHART.text }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 10 }} />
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
    </figure>
  );
}
