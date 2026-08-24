'use client';

import { useQuery } from '@tanstack/react-query';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the dashboard's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts';
import Spinner from '@/components/ui/spinner';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { CHART, CAT_PALETTE, seriesColor } from '@/components/charts/chart-tokens';

// Fleet statuses that carry a reserved semantic meaning take the shared chart
// status tokens; the rest draw from CAT_PALETTE so every slice stays
// distinguishable on the cream surface without inventing new hues.
const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: CHART.emerald,
  REPLACEMENT: CHART.amber,
  WORKSHOP: CHART.red,
  SHORT_TERM: CHART.sky,
  PENDING_CLOSE: CHART.orange,
  PENDING_QC: CAT_PALETTE[3],
  DECOMMISSIONED: CHART.neutral,
  RESERVED: CAT_PALETTE[4],
};

interface WorkItem {
  vehicleNumber: string;
  model?: string;
  customer?: string;
  cce?: string;
  days?: number | null;
  recallDate?: string;
}

interface DashboardData {
  totalVehicles: number;
  assignedVehicles: number;
  idleVehicles: number;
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
  worklists: {
    servicingOverdue: WorkItem[];
    recallsUnbooked: WorkItem[];
    avpOverdue: WorkItem[];
    ltaOverdue: WorkItem[];
  };
}

// ── Section header — eyebrow + title for clear hierarchy ───────────────
function SectionHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="text-3xs font-bold uppercase tracking-[0.14em] text-amber-600">{eyebrow}</p>
        <h2 className="mt-0.5 text-lg font-bold text-charcoal">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ── Hero health stat — large figure, semantic accent ───────────────────
function HealthStat({ label, value, sub, accent = 'charcoal', href }: {
  label: string; value: number | string; sub?: string;
  accent?: 'charcoal' | 'red' | 'amber' | 'green'; href?: string;
}) {
  const accentMap = {
    charcoal: { v: 'text-charcoal', bar: 'bg-charcoal' },
    red: { v: 'text-red-600', bar: 'bg-red-500' },
    amber: { v: 'text-amber-600', bar: 'bg-amber-500' },
    green: { v: 'text-emerald-600', bar: 'bg-emerald-500' },
  }[accent];
  const inner = (
    <>
      <span className={`absolute inset-y-0 left-0 w-1 ${accentMap.bar}`} aria-hidden />
      <p className="text-2xs font-semibold uppercase tracking-label text-neutral-500">{label}</p>
      <p className={`mt-1 text-3xl font-bold leading-none ${accentMap.v}`}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-neutral-500">{sub}</p>}
    </>
  );
  const base = 'relative overflow-hidden rounded-xl border border-neutral-200 bg-white pl-5 pr-4 py-4';
  return href ? (
    <a href={href} className={`${base} block transition-all hover:-translate-y-0.5 hover:shadow-md hover:border-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}>{inner}</a>
  ) : (
    <div className={base}>{inner}</div>
  );
}

// ── Worklist card — actionable list of at-risk vehicles ────────────────
interface WorklistRow { plate: string; sub: string; trail: string; trailTone: StatusTone }
function WorklistCard({ title, accent, total, rows, href }: {
  title: string; accent: 'red' | 'amber'; total: number; rows: WorklistRow[]; href: string;
}) {
  const headTone = accent === 'red'
    ? 'bg-red-50 text-red-700 border-red-100'
    : 'bg-amber-50 text-amber-700 border-amber-100';
  const allClear = total === 0;
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white">
      <div className={`flex items-center justify-between border-b px-4 py-2.5 ${headTone}`}>
        <span className="text-xs font-bold uppercase tracking-label">{title}</span>
        <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs font-bold">{total}</span>
      </div>
      {allClear ? (
        <div className="flex flex-1 items-center justify-center gap-2 px-4 py-8 text-xs text-emerald-600">
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
          All clear
        </div>
      ) : (
        <>
          <ul className="divide-y divide-neutral-100">
            {rows.map((r) => (
              <li key={`${r.plate}-${r.sub}`} className="flex items-center gap-3 px-4 py-2">
                <span className="font-mono text-xs font-bold text-charcoal">{r.plate}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-neutral-500" title={r.sub}>{r.sub}</span>
                <StatusBadge tone={r.trailTone} size="sm" className="shrink-0 rounded-md">{r.trail}</StatusBadge>
              </li>
            ))}
          </ul>
          {total > rows.length && (
            <a href={href} className="mt-auto block border-t border-neutral-100 px-4 py-2 text-center text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
              View all {total} →
            </a>
          )}
        </>
      )}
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

// ── CCE workload — accountability lens, ranked by overdue burden ───────
function CceWorkload({ rows }: { rows: DashboardData['charts']['cceWorkload'] }) {
  const ranked = rows
    .toSorted((a, b) => (Number(b.svcCritical) - Number(a.svcCritical)) || (Number(b.vehicles) - Number(a.vehicles)))
    .slice(0, 10);
  const maxVehicles = Math.max(1, ...ranked.map((r) => Number(r.vehicles)));
  if (ranked.length === 0) {
    return <div className="px-4 py-8 text-center text-xs text-neutral-400">No CCE assignments</div>;
  }
  return (
    <ul className="space-y-2.5">
      {ranked.map((r) => {
        const vehicles = Number(r.vehicles);
        const critical = Number(r.svcCritical);
        const due = Number(r.svcOverdue);
        return (
          <li key={String(r.cce)} className="flex items-center gap-3">
            <span className="w-28 shrink-0 truncate text-xs font-semibold text-charcoal" title={String(r.cce)}>{r.cce}</span>
            <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-neutral-100">
              <div className="h-full rounded-md bg-charcoal/80" style={{ width: `${(vehicles / maxVehicles) * 100}%` }} />
              <span className="absolute inset-y-0 left-2 flex items-center text-3xs font-bold text-white mix-blend-difference">{vehicles}</span>
            </div>
            <div className="flex w-24 shrink-0 justify-end gap-1.5">
              {critical > 0 && <StatusBadge tone="danger" size="sm" className="rounded-md">{critical} crit</StatusBadge>}
              {due - critical > 0 && <StatusBadge tone="warning" size="sm" className="rounded-md">{due - critical} due</StatusBadge>}
              {due === 0 && <StatusBadge tone="success" size="sm" className="rounded-md">ok</StatusBadge>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function overdueTone(days: number | null | undefined): StatusTone {
  if (days == null) return 'neutral';
  return days <= -30 ? 'danger' : 'warning';
}
function overdueText(days: number | null | undefined): string {
  if (days == null) return '—';
  return `${Math.abs(days)}d`;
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
  const wl = d.worklists ?? { servicingOverdue: [], recallsUnbooked: [], avpOverdue: [], ltaOverdue: [] };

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

  const actionTotal = kpis.servicing.overdue + kpis.recalls.unbooked + kpis.avp.overdue + kpis.lta.overdue;
  // Utilization = vehicles assigned to a customer / total fleet (IDLE/unassigned excluded).
  const assigned = d.assignedVehicles ?? Math.max(0, d.totalVehicles - (d.idleVehicles ?? 0));
  const idle = d.idleVehicles ?? Math.max(0, d.totalVehicles - assigned);
  const utilPct = d.totalVehicles > 0 ? Math.round((assigned / d.totalVehicles) * 100) : 0;

  return (
    <div className="space-y-8 bg-[var(--color-muted-bg)] p-4 md:p-6">
      {/* ── Fleet health hero band ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Management Overview" title="Fleet Health" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <HealthStat label="Total Fleet" value={d.totalVehicles.toLocaleString()} sub={`${assigned.toLocaleString()} assigned`} href="/fleet?tab=cce-fleet-listing" />
          <HealthStat label="Utilization" value={`${utilPct}%`} sub={`${idle.toLocaleString()} idle`} accent={utilPct >= 90 ? 'green' : 'amber'} href="/fleet?tab=idle-vehicle" />
          <HealthStat label="Action Items" value={actionTotal} sub="overdue across fleet" accent={actionTotal > 0 ? 'red' : 'green'} />
          <HealthStat label="Active Accidents" value={kpis.accidents.active} sub={`${kpis.accidents.longStay} over 30 days`} accent={kpis.accidents.active > 0 ? 'red' : 'green'} />
          <HealthStat label="Avg Days in WS" value={kpis.accidents.avgDaysInWs} sub="accident repairs" accent="charcoal" />
        </div>
      </section>

      {/* ── Action required worklists ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Act Now" title="Action Required" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <WorklistCard
            title="Servicing Overdue"
            accent="red"
            total={kpis.servicing.overdue}
            href="/fleet?tab=fmp-servicing"
            rows={wl.servicingOverdue.map((r) => ({
              plate: String(r.vehicleNumber),
              sub: [r.model, r.cce].filter(Boolean).join(' · '),
              trail: overdueText(r.days),
              trailTone: overdueTone(r.days),
            }))}
          />
          <WorklistCard
            title="Recalls Unbooked"
            accent="amber"
            total={kpis.recalls.unbooked}
            href="/fleet?tab=recalls"
            rows={wl.recallsUnbooked.map((r) => ({
              plate: String(r.vehicleNumber),
              sub: [r.model, r.cce].filter(Boolean).join(' · '),
              trail: r.recallDate ? String(r.recallDate).slice(0, 10) : 'recall',
              trailTone: 'warning' as StatusTone,
            }))}
          />
          <WorklistCard
            title="AVP Overdue"
            accent="amber"
            total={kpis.avp.overdue}
            href="/fleet?tab=avp"
            rows={wl.avpOverdue.map((r) => ({
              plate: String(r.vehicleNumber),
              sub: [r.customer, r.cce].filter(Boolean).join(' · '),
              trail: overdueText(r.days),
              trailTone: overdueTone(r.days),
            }))}
          />
          <WorklistCard
            title="LTA Overdue"
            accent="red"
            total={kpis.lta.overdue}
            href="/fleet?tab=lta-inspection"
            rows={wl.ltaOverdue.map((r) => ({
              plate: String(r.vehicleNumber),
              sub: String(r.model ?? ''),
              trail: overdueText(r.days),
              trailTone: overdueTone(r.days),
            }))}
          />
        </div>
      </section>

      {/* ── CCE workload + compliance bars ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Accountability" title="CCE Workload & Compliance" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <p className="mb-3 text-xs font-semibold text-charcoal">Vehicles per CCE <span className="font-normal text-neutral-400">· ranked by overdue burden</span></p>
            <CceWorkload rows={charts.cceWorkload} />
          </div>
          <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4">
            <AlertBar
              label="LTA Inspection Status"
              levels={[
                { name: 'OK', value: kpis.lta.ok, color: CHART.emerald },
                { name: 'Due Soon', value: kpis.lta.dueSoon, color: CHART.amber },
                { name: 'Overdue', value: kpis.lta.overdue, color: CHART.red },
              ]}
            />
            <AlertBar
              label="Servicing Alerts"
              levels={[
                { name: 'Not Due', value: kpis.servicing.notDue, color: CHART.emerald },
                { name: 'Due Soon', value: kpis.servicing.dueSoon, color: CHART.amber },
                { name: 'Servicing Due', value: kpis.servicing.servicingDue, color: CHART.orange },
                { name: 'Overdue', value: kpis.servicing.overdue, color: CHART.red },
              ]}
            />
            <AlertBar
              label="VEP Installation"
              levels={[
                { name: 'Completed', value: kpis.vep.completed, color: CHART.emerald },
                { name: 'Need Install', value: kpis.vep.needInstall, color: CHART.amber },
                { name: 'Other', value: Math.max(0, kpis.vep.total - kpis.vep.completed - kpis.vep.needInstall), color: CHART.neutral },
              ]}
            />
          </div>
        </div>
      </section>

      {/* ── Fleet composition charts ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Composition" title="Fleet Breakdown" />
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
                      <text x={x} y={y} textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" fontSize={9} fill={CHART.text}>
                        {name} ({value})
                      </text>
                    );
                  }}
                  labelLine={false}
                >
                  {charts.statusDistribution.map((entry, i) => (
                    <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || seriesColor(i)} />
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
                <Bar dataKey="count" fill={CHART.charcoal} radius={[0, 4, 4, 0]} />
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
                  <Bar dataKey="count" fill={CHART.amber} name="Vehicles" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="avgDaysOut" fill={CHART.red} name="Avg Days Out" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              </figure>
            ) : (
              <div className="flex h-[240px] items-center justify-center text-xs text-neutral-400">No vehicles currently out</div>
            )}
          </div>
        </div>
      </section>

      {/* ── Accident deep dive ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Backlog" title="Accident Summary" />
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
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
      </section>
    </div>
  );
}
