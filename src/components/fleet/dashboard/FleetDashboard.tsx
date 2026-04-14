'use client';

import { useQuery } from '@tanstack/react-query';
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts';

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

function KpiCard({ label, value, sub, color = 'charcoal' }: { label: string; value: number | string; sub?: string; color?: string }) {
  const colorMap: Record<string, string> = {
    charcoal: 'text-charcoal',
    red: 'text-red-600',
    amber: 'text-amber-600',
    green: 'text-emerald-600',
    blue: 'text-blue-600',
  };
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{label}</p>
      <p className={`text-2xl font-bold ${colorMap[color] || colorMap.charcoal}`}>{value}</p>
      {sub && <p className="text-[10px] text-neutral-500">{sub}</p>}
    </div>
  );
}

function AlertBar({ label, levels }: { label: string; levels: { name: string; value: number; color: string }[] }) {
  const total = levels.reduce((s, l) => s + l.value, 0);
  if (total === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-charcoal">{label}</span>
        <span className="text-[11px] text-neutral-500">{total} total</span>
      </div>
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-neutral-100">
        {levels.map((l) => {
          const pct = (l.value / total) * 100;
          if (pct === 0) return null;
          return (
            <div
              key={l.name}
              className="relative flex items-center justify-center text-[11px] font-bold text-white"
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
          <span key={l.name} className="flex items-center gap-1 text-[10px] text-neutral-500">
            <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: l.color }} />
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
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
    </div>
  );

  if (isError || !data?.data) return (
    <div className="p-8 text-center text-sm text-red-600">Failed to load fleet dashboard</div>
  );

  const d = data.data;
  const { kpis, charts } = d;

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Total Fleet" value={d.totalVehicles.toLocaleString()} />
        <KpiCard label="Active Accidents" value={kpis.accidents.active} sub={`${kpis.accidents.total} total | ${kpis.accidents.longStay} >30d`} color="red" />
        <KpiCard label="LTA Overdue" value={kpis.lta.overdue} sub={`${kpis.lta.dueSoon} due soon`} color={kpis.lta.overdue > 0 ? 'red' : 'green'} />
        <KpiCard label="Servicing Overdue" value={kpis.servicing.overdue} sub={`${kpis.servicing.servicingDue} due | ${kpis.servicing.dueSoon} soon`} color={kpis.servicing.overdue > 0 ? 'red' : 'green'} />
        <KpiCard label="Recalls Unbooked" value={kpis.recalls.unbooked} sub={`${kpis.recalls.total} total`} color={kpis.recalls.unbooked > 0 ? 'amber' : 'green'} />
        <KpiCard label="AVP Overdue" value={kpis.avp.overdue} sub={`${kpis.avp.dueSoon} due soon`} color={kpis.avp.overdue > 0 ? 'amber' : 'green'} />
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
        </div>

        {/* Top Models Bar */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">Top 10 Vehicle Models</p>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={charts.topModels} layout="vertical" margin={{ left: 10, right: 20 }}>
              <XAxis type="number" tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
              <Tooltip />
              <Bar dataKey="count" fill="#1e293b" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Replacement Pool */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">Vehicles Out (Replacement Pool)</p>
          {charts.replacementPool.length > 0 ? (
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
            <p className="text-[10px] text-neutral-500">Total Cases</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-red-600">{kpis.accidents.active}</p>
            <p className="text-[10px] text-neutral-500">Active / Open</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-blue-600">{kpis.accidents.recoverable}</p>
            <p className="text-[10px] text-neutral-500">Recoverable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-amber-600">{kpis.accidents.nonClaimable}</p>
            <p className="text-[10px] text-neutral-500">Non-Claimable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-charcoal">{kpis.accidents.avgDaysInWs}</p>
            <p className="text-[10px] text-neutral-500">Avg Days in WS</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-red-600">{kpis.accidents.longStay}</p>
            <p className="text-[10px] text-neutral-500">&gt;30 Days in WS</p>
          </div>
        </div>
      </div>

      {/* CCE Workload */}
      {charts.cceWorkload.length > 0 && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="mb-3 text-xs font-semibold text-charcoal">CCE Workload Distribution</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-3 py-2 text-left font-semibold text-neutral-500">CCE</th>
                  <th className="px-3 py-2 text-right font-semibold text-neutral-500">Vehicles</th>
                  <th className="px-3 py-2 text-right font-semibold text-neutral-500">SVC Overdue</th>
                  <th className="px-3 py-2 text-right font-semibold text-neutral-500">Critical</th>
                  <th className="px-3 py-2 text-left font-semibold text-neutral-500">Load</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {charts.cceWorkload.map((c) => {
                  const maxVehicles = charts.cceWorkload[0]?.vehicles || 1;
                  const pct = Math.round((c.vehicles / maxVehicles) * 100);
                  return (
                    <tr key={c.cce} className="hover:bg-neutral-50/50">
                      <td className="px-3 py-1.5 font-semibold text-charcoal">{c.cce}</td>
                      <td className="px-3 py-1.5 text-right text-neutral-600">{c.vehicles}</td>
                      <td className="px-3 py-1.5 text-right">
                        {c.svcOverdue > 0 ? <span className="text-orange-600 font-semibold">{c.svcOverdue}</span> : <span className="text-neutral-300">0</span>}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {c.svcCritical > 0 ? <span className="text-red-600 font-bold">{c.svcCritical}</span> : <span className="text-neutral-300">0</span>}
                      </td>
                      <td className="px-3 py-1.5 w-40">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
                            <div className="h-full rounded-full bg-charcoal" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[11px] text-neutral-500 w-8 text-right">{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
