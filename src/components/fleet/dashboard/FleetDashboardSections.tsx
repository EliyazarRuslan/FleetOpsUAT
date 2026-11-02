'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the dashboard's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip,
  Legend,
} from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import type { StatusTone } from '@/components/ui/StatusBadge';
import { CHART, CAT_PALETTE, seriesColor } from '@/components/charts/chart-tokens';
import { chartSummaries, overdueText, overdueTone } from './fleetDashboard.helpers';
import { AlertBar, CceWorkload, HealthStat, SectionHeader, WorklistCard } from './FleetDashboardParts';
import type { DashboardData } from './types';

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

type Kpis = DashboardData['kpis'];

/* ── Fleet health hero band ── */
export function FleetHealthBand({
  totalVehicles,
  assigned,
  idle,
  utilPct,
  actionTotal,
  accidents,
}: {
  totalVehicles: number;
  assigned: number;
  idle: number;
  utilPct: number;
  actionTotal: number;
  accidents: Kpis['accidents'];
}) {
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Management Overview" title="Fleet Health" />
      <div className="signature-stats grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <HealthStat label="Total Fleet" value={totalVehicles.toLocaleString()} sub={`${assigned.toLocaleString()} assigned`} href="/fleet?tab=cce-fleet-listing" />
        <HealthStat label="Utilization" value={`${utilPct}%`} sub={`${idle.toLocaleString()} idle`} accent={utilPct >= 90 ? 'green' : 'amber'} href="/fleet?tab=idle-vehicle" />
        <HealthStat label="Action Items" value={actionTotal} sub="overdue across fleet" accent={actionTotal > 0 ? 'red' : 'green'} />
        <HealthStat label="Active Accidents" value={accidents.active} sub={`${accidents.longStay} over 30 days`} accent={accidents.active > 0 ? 'red' : 'green'} />
        <HealthStat label="Avg Days in WS" value={accidents.avgDaysInWs} sub="accident repairs" accent="charcoal" />
      </div>
    </section>
  );
}

/* ── Action required worklists ── */
export function WorklistsSection({ kpis, wl }: { kpis: Kpis; wl: DashboardData['worklists'] }) {
  return (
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
  );
}

/* ── CCE workload + compliance bars ── */
export function AccountabilitySection({ kpis, cceWorkload }: { kpis: Kpis; cceWorkload: DashboardData['charts']['cceWorkload'] }) {
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Accountability" title="CCE Workload & Compliance" />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
          <p className="mb-3 text-xs font-semibold text-ink">Vehicles per CCE <span className="font-normal text-neutral-400">· ranked by overdue burden</span></p>
          <CceWorkload rows={cceWorkload} />
        </div>
        <div className="space-y-4 rounded-xl border border-neutral-200 bg-surface-raised p-4">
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
  );
}

/* ── Fleet composition charts ── */
export function CompositionSection({ charts }: { charts: DashboardData['charts'] }) {
  const { statusSummary, topModelsSummary, replacementSummary } = chartSummaries(charts);
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Composition" title="Fleet Breakdown" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {/* Status Pie */}
        <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
          <p className="mb-3 text-xs font-semibold text-ink">Vehicle Status Distribution</p>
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
        <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
          <p className="mb-3 text-xs font-semibold text-ink">Top 10 Vehicle Models</p>
          <figure role="img" aria-label={topModelsSummary}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={charts.topModels} layout="vertical" margin={{ left: 10, right: 20 }}>
              <XAxis type="number" tick={{ fontSize: 10, fill: CHART.text }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 9, fill: CHART.text }} width={120} />
              <Tooltip />
              <Bar dataKey="count" fill={CHART.charcoal} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
          </figure>
        </div>

        {/* Replacement Pool */}
        <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
          <p className="mb-3 text-xs font-semibold text-ink">Vehicles Out (Replacement Pool)</p>
          {charts.replacementPool.length > 0 ? (
            <figure role="img" aria-label={replacementSummary}>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={charts.replacementPool} margin={{ left: 0, right: 20 }}>
                <XAxis dataKey="status" tick={{ fontSize: 9, fill: CHART.text }} />
                <YAxis tick={{ fontSize: 10, fill: CHART.text }} />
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
  );
}

/* ── Accident deep dive ── */
export function AccidentSummarySection({ accidents }: { accidents: Kpis['accidents'] }) {
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Backlog" title="Accident Summary" />
      <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <div className="text-center">
            <p className="text-2xl font-bold text-ink">{accidents.total}</p>
            <p className="text-xs text-neutral-500">Total Cases</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-[var(--status-danger-fg)]">{accidents.active}</p>
            <p className="text-xs text-neutral-500">Active / Open</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-[var(--status-info-fg)]">{accidents.recoverable}</p>
            <p className="text-xs text-neutral-500">Recoverable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-[var(--status-warning-fg)]">{accidents.nonClaimable}</p>
            <p className="text-xs text-neutral-500">Non-Claimable</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-ink">{accidents.avgDaysInWs}</p>
            <p className="text-xs text-neutral-500">Avg Days in WS</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-[var(--status-danger-fg)]">{accidents.longStay}</p>
            <p className="text-xs text-neutral-500">&gt;30 Days in WS</p>
          </div>
        </div>
      </div>
    </section>
  );
}
