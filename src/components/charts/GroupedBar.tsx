'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { CHART_TEXT_MIN } from './chart-tokens';
import ChartEmpty from './ChartEmpty';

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
}

// ── Grouped / stacked vertical bars (recharts) ────────────────────────────
// New chart matching FleetDashboard's recharts usage (XAxis/YAxis tick sizes,
// Tooltip, Legend, rounded bar radii). One <Bar> per series; pass stacked to
// share a stackId.
export default function GroupedBar({ data, xKey, bars, height = 240, stacked = false }: GroupedBarProps) {
  const ariaLabel = `Grouped bar chart: ${bars.map((b) => b.label).join(', ')}`;

  if (!data || data.length === 0) {
    return <ChartEmpty height={height} />;
  }

  return (
    <figure role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ left: 0, right: 20 }}>
          <XAxis dataKey={xKey} tick={{ fontSize: CHART_TEXT_MIN }} interval={0} tickFormatter={shortTick} />
          <YAxis tick={{ fontSize: CHART_TEXT_MIN }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: CHART_TEXT_MIN }} />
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
