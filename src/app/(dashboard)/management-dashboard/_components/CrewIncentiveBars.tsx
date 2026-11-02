'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CAT_PALETTE } from '@/components/charts';
import type { CrewIncentive } from '@/lib/managementDashboard/types';
import { moneyCompact } from '../_lib/format';
import { barsHeight, incentiveBarRows } from '../_lib/incentives.helpers';

const SEGMENTS = [
  { key: 'detailing', label: 'Detailing', color: CAT_PALETTE[1] },
  { key: 'recoveryExRoster', label: 'Recovery', color: CAT_PALETTE[0] },
  { key: 'rosterDuty', label: 'Roster duty', color: CAT_PALETTE[4] },
] as const;

const moneyLabel = (value: React.ReactNode) => (Number(value) ? moneyCompact(Number(value)) : '');
const axisMoney = (value: number) => moneyCompact(value);
const tipMoney = (value: unknown) => moneyCompact(Number(value));

/** Payout per crew member, split into the three earning sources. */
export default function CrewIncentiveBars({ crew }: { crew: CrewIncentive[] }) {
  if (crew.length === 0) return <p className="py-16 text-center text-xs text-neutral-400">No incentive rows for this month</p>;

  const rows = incentiveBarRows(crew);
  const top = rows[0];
  // Recharts skips labels on a zero-width segment, so crew with no roster duty
  // would lose their total. A hair-wide transparent segment closes the stack
  // and carries the label at the true end of every bar.
  const anchor = Math.max(...rows.map((row) => row.total), 1) * 0.002;
  const data = rows.map((row) => ({ ...row, anchor }));

  return (
    <figure
      role="img"
      aria-label={`Incentive payout for ${rows.length} crew; highest ${top.name} at ${moneyCompact(top.total)}`}
      className="text-neutral-500"
    >
      <ResponsiveContainer width="100%" height={barsHeight(rows.length)}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 56, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--color-neutral-200)" />
          <XAxis type="number" tickFormatter={axisMoney} tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="name" width={150} tick={{ fill: 'currentColor', fontSize: 10 }} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'rgba(28,28,30,0.04)' }} formatter={tipMoney} contentStyle={{ fontSize: 11, borderRadius: 12, border: '1px solid var(--color-warm-border)' }} />
          <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
          {SEGMENTS.map((segment, index) => (
            <Bar key={segment.key} dataKey={segment.key} name={segment.label} stackId="pay" fill={segment.color} maxBarSize={20} radius={index === SEGMENTS.length - 1 ? [0, 4, 4, 0] : undefined} />
          ))}
          <Bar dataKey="anchor" stackId="pay" fill="transparent" legendType="none" maxBarSize={20} isAnimationActive={false}>
            <LabelList dataKey="total" position="right" fontSize={10} fontWeight={600} fill="currentColor" formatter={moneyLabel} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
