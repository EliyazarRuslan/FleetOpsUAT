'use client';

import { useQuery } from '@tanstack/react-query';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the dashboard's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts';
import Spinner from '@/components/ui/spinner';

const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: '#22c55e',
  REPLACEMENT: '#f59e0b',
  WORKSHOP: '#ef4444',
  SHORT_TERM: '#3b82f6',
  PENDING_CLOSE: '#8b5cf6',
  PENDING_QC: '#ec4899',
  DECOMMISSIONED: '#6b7280',
  RESERVED: '#06b6d4',
};

const PIE_COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#3b82f6', '#8b5cf6', '#ec4899', '#6b7280', '#06b6d4'];

interface DashboardData {
  totalVehicles: number;
  kpis: {
    accidents: { total: number; active: number; recoverable: number; nonClaimable: number; avgDaysInWs: number; longStay: number };
    lta: { total: number; overdue: number; dueSoon: number; ok: number };
    servicing: { total: number; notDue: number; dueSoon: number; servicingDue: number; overdue: number };
    vep: { total: number; needInstall: number; completed: number };
    avp: { total: number; overdue: number; dueSoon: number };
    recalls: { total: number; unbooked: number };
  };
  charts: {
    statusDistribution: { name: string; value: number }[];
    topModels: { name: string; count: number }[];
    replacementPool: { status: string; count: number; avgDaysOut: number }[];
    cceWorkload: { cce: string; vehicles: number; svcOverdue: number; svcCritical: number }[];
  };
}

function KpiCard({
  label,
  value,
  sub,
  color = 'charcoal',
  href,
}: {
  label: string;
  value: number | string;
  sub?: string;
  color?: string;
  href?: string;
}) {
  const colorMap: Record<string, string> = {
    charcoal: 'text-charcoal',
    red: 'text-red-600',
    amber: 'text-amber-600',
    green: 'text-emerald-600',
    blue: 'text-blue-600',
  };
  const content = (
    <>
      <p className="label-th">{label}</p>
      <p className={`text-2xl font-bold ${colorMap[color] || colorMap.charcoal}`}>{value}</p>
      {sub && <p className="text-xs text-neutral-500">{sub}</p>}
    </>
  );
  const shared = 'rounded-xl border border-neutral-200 bg-white p-4 space-y-1';
  if (href) {
    return (
      <a
        href={href}
        aria-label={`${label} — open filtered list`}
        className={`${shared} block transition-colors hover:bg-[var(--color-muted-bg)] hover:border-[var(--color-primary)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40`}
      >
        {content}
      </a>
    );
  }
  return <div className={shared}>{content}</div>;
}

function AlertBar({ label, levels }: { label: string; levels: { name: string; value: number; color: string }[] }) {
  const total = levels.reduce((s, l) => s + l.value, 0);
  if (total === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-charcoal">{label}</span>
        <span className="text-xs text-neutral-500">{total} total</span>
      </div>
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-neutral-100">
        {levels.map((l) => {
          const pct = (l.value / total) * 100;
          if (pct === 0) return null;
          return (
            <div
              key={l.name}
              className="relative flex items-center justify-center text-xs font-bold text-white"
              style={{ width: `${pct}%`, backgroundColor: l.color, minWidth: l.value > 0 ? 24 : 0 }}
              title={`${l.name}: ${l.value}`}
            >
              {l.value}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
        {levels.map((l) => (
          <span key={l.name} className="flex items-center gap-1 text-xs text-neutral-500">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: l.color }} />
            {l.name} ({l.value})
          </span>
        ))}
      </div>
    </div>
  );
}

export default function FleetDashboard() {
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: DashboardData }>({
    queryKey: ['fleet-dashboard'],
    queryFn: async () => {
      const res = await fetch('/api/fleet/dashboard');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  if (isLoading) return (
    <div className="flex items-center justify-center py-20">
      <Spinner size="md" />
    </div>
  );

  if (isError || !data?.data) return (
    <div className="p-8 text-center text-sm text-red-600">Failed to load fleet dashboard</div>
  );

  const d = data.data;
  const { kpis, charts } = d;

  // a11y summaries for chart figures
  const statusSummary = charts.statusDistribution.length
    ? `Vehicle status distribution: ${charts.statusDistribution.map(s => `${s.value} ${s.name.toLowerCase()}`).join(', ')}`
    : 'Vehicle status distribution: no data';
  const topModelsSummary = charts.topModels.length
    ? `Top vehicle models: ${charts.topModels.slice(0, 3).map(m => `${m.name} (${m.count})`).join(', ')}${charts.topModels.length > 3 ? `, plus ${charts.topModels.length - 3} more` : ''}`
    : 'Top vehicle models: no data';
  const replacementTotal = charts.replacementPool.reduce((s, p) => s + p.count, 0);
  const replacementAvgDays = charts.replacementPool.length
    ? Math.round(charts.replacementPool.reduce((s, p) => s + p.avgDaysOut, 0) / charts.replacementPool.length)
    : 0;
  const replacementSummary = charts.replacementPool.length
    ? `Replacement pool: ${replacementTotal} vehicles out across ${charts.replacementPool.length} statuses, avg ${replacementAvgDays} days out`
    : 'Replacement pool: no vehicles currently out';

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Total Fleet" value={d.totalVehicles.toLocaleString()} href="/fleet?tab=fleet-listing" />
        <KpiCard label="Active Accidents" value={kpis.accidents.active} sub={`${kpis.accidents.total} total | ${kpis.accidents.longStay} >30d`} color="red" href="/accidents" />
        <KpiCard label="LTA Overdue" value={kpis.lta.overdue} sub={`${kpis.lta.dueSoon} due soon`} color={kpis.lta.overdue > 0 ? 'red' : 'green'} href="/fleet?tab=lta-inspection" />
        <KpiCard label="Servicing Overdue" value={kpis.servicing.overdue} sub={`${kpis.servicing.servicingDue} due | ${kpis.servicing.dueSoon} soon`} color={kpis.servicing.overdue > 0 ? 'red' : 'green'} href="/fleet?tab=fmp-servicing" />
        <KpiCard label="Recalls Unbooked" value={kpis.recalls.unbooked} sub={`${kpis.recalls.total} total`} color={kpis.recalls.unbooked > 0 ? 'amber' : 'green'} href="/fleet?tab=recalls" />
        <KpiCard label="AVP Overdue" value={kpis.avp.overdue} sub={`${kpis.avp.dueSoon} due soon`} color={kpis.avp.overdue > 0 ? 'amber' : 'green'} href="/fleet?tab=avp" />
      </div>

      {/* Alert Bars */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4">
          <AlertBar
            label="LTA Inspection Status"
            levels={[
              { name: 'OK', value: kpis.lta.ok, color: '#22c55e' },
              { name: 'Due Soon', value: kpis.lta.dueSoon, color: '#f59e0b' },
              { name: 'Overdue', value: kpis.lta.overdue, color: '#ef4444' },
            ]}
          />
          <AlertBar
            label="Servicing Alerts"
            levels={[
              { name: 'Not Due', value: kpis.servicing.notDue, color: '#22c55e' },
              { name: 'Due Soon', value: kpis.servicing.dueSoon, color: '#eab308' },
              { name: 'Servicing Due', value: kpis.servicing.servicingDue, color: '#f97316' },
              { name: 'Overdue', value: kpis.servicing.overdue, color: '#ef4444' },
            ]}
          />
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4">
          <AlertBar
            label="Accident Claims"
            levels={[
              { name: 'Recoverable', value: kpis.accidents.recoverable, color: '#3b82f6' },
              { name: 'Non-Claimable', value: kpis.accidents.nonClaimable, color: '#ef4444' },
              { name: 'Other', value: Math.max(0, kpis.accidents.total - kpis.accidents.recoverable - kpis.accidents.nonClaimable), color: '#6b7280' },
            ]}
          />
          <AlertBar
            label="VEP Installation"
            levels={[
              { name: 'Completed', value: kpis.vep.completed, color: '#22c55e' },
              { name: 'Need Install', value: kpis.vep.needInstall, color: '#f59e0b' },
              { name: 'Other', value: Math.max(0, kpis.vep.total - kpis.vep.completed - kpis.vep.needInstall), color: '#d4d4d4' },
            ]}
          />
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {/* Status Pie */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">Vehicle Status Distribution</p>
          <figure role="img" aria-label={statusSummary}>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie
                data={charts.statusDistribution}
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={90}
                paddingAngle={2}
                dataKey="value"
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                label={({ name, value, cx, cy, midAngle, outerRadius }: any) => {
                  const RADIAN = Math.PI / 180;
                  const radius = outerRadius + 18;
                  const x = cx + radius * Math.cos(-midAngle * RADIAN);
                  const y = cy + radius * Math.sin(-midAngle * RADIAN);
                  return (
                    <text x={x} y={y} textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" fontSize={9} fill="#555">
                      {name} ({value})
                    </text>
                  );
                }}
                labelLine={false}
              >
                {charts.statusDistribution.map((entry, i) => (
                  <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          </figure>
        </div>

        {/* Top Models Bar */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">Top 10 Vehicle Models</p>
          <figure role="img" aria-label={topModelsSummary}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={charts.topModels} layout="vertical" margin={{ left: 10, right: 20 }}>
              <XAxis type="number" tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
              <Tooltip />
              <Bar dataKey="count" fill="#1e293b" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
          </figure>
        </div>

        {/* Replacement Pool */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">Vehicles Out (Replacement Pool)</p>
          {charts.replacementPool.length > 0 ? (
            <figure role="img" aria-label={replacementSummary}>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={charts.replacementPool} margin={{ left: 0, right: 20 }}>
                <XAxis dataKey="status" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v, name) => name === 'avgDaysOut' ? `${v} days` : v} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="count" fill="#f59e0b" name="Vehicles" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avgDaysOut" fill="#ef4444" name="Avg Days Out" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            </figure>
          ) : (
            <div className="flex h-[240px] items-center justify-center text-xs text-neutral-400">No vehicles currently out</div>
          )}
        </div>
      </div>

      {/* Accident Deep Dive */}
      <div className="rounded-xl border border-neutral-200 bg-white p-4">
        <p className="mb-3 text-xs font-semibold text-charcoal">Accident Backlog Summary</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <div className="text-center">
            <p className="text-2xl font-bold text-charcoal">{kpis.accidents.total}</p>
            <p className="text-xs text-neutral-500">Total Cases</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-red-600">{kpis.accidents.active}</p>
            <p className="text-xs text-neutral-500">Active / Open</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-blue-600">{kpis.accidents.recoverable}</p>
            <p className="text-xs text-neutral-500">Recoverable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-amber-600">{kpis.accidents.nonClaimable}</p>
            <p className="text-xs text-neutral-500">Non-Claimable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-charcoal">{kpis.accidents.avgDaysInWs}</p>
            <p className="text-xs text-neutral-500">Avg Days in WS</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-red-600">{kpis.accidents.longStay}</p>
            <p className="text-xs text-neutral-500">&gt;30 Days in WS</p>
          </div>
        </div>
      </div>

    </div>
  );
}
