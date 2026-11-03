'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import type { StatusTone } from '@/components/ui/StatusBadge';
import { CHART } from '@/components/charts/chart-tokens';
import { fmtDate } from '@/lib/format/date';
import { cleanCce } from '../cceDisplay';
import { overdueText, overdueTone } from './fleetDashboard.helpers';
import { AlertBar, CceWorkload, SectionTitle, WorklistCard } from './FleetDashboardParts';
import type { DashboardData, WorkItem } from './types';

type Kpis = DashboardData['kpis'];

const joinSub = (...parts: unknown[]) => parts.map((p) => (p == null ? '' : String(p).trim())).filter(Boolean).join(' · ');

/* ── Fleet health KPIs ── */
export function FleetHealthBand({
  totalVehicles,
  assigned,
  idle,
  utilPct,
  actionTotal,
}: {
  totalVehicles: number;
  assigned: number;
  idle: number;
  utilPct: number;
  actionTotal: number;
}) {
  const router = useRouter();
  return (
    <section className="space-y-3" aria-labelledby="fleet-health-heading">
      <h2 id="fleet-health-heading" className="section-title">Fleet health</h2>
      <StatStrip
        hideWhenAllZero={false}
        items={[
          { label: 'Total fleet', value: totalVehicles, sub: `${assigned.toLocaleString('en-SG')} assigned`, onClick: () => router.push('/fleet?tab=cce-fleet-listing') },
          { label: 'Utilization', value: `${utilPct}%`, sub: `${idle.toLocaleString('en-SG')} idle`, tone: utilPct >= 90 ? 'success' : 'warning', onClick: () => router.push('/fleet?tab=idle-vehicle') },
          { label: 'Action items', value: actionTotal, sub: 'Overdue across fleet', tone: 'danger' },
        ]}
      />
    </section>
  );
}

function plateOf(r: WorkItem) {
  return String(r.vehicleNumber);
}

/* ── Action required worklists ── */
export function WorklistsSection({ kpis, wl }: { kpis: Kpis; wl: DashboardData['worklists'] }) {
  return (
    <section className="space-y-3">
      <SectionTitle title="Action required" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <WorklistCard
          title="Servicing overdue"
          accent="red"
          total={kpis.servicing.overdue}
          href="/fleet?tab=fmp-servicing"
          rows={wl.servicingOverdue.map((r) => ({ plate: plateOf(r), sub: joinSub(r.model, cleanCce(r.cce)), trail: overdueText(r.days), trailTone: overdueTone(r.days) }))}
        />
        <WorklistCard
          title="Recalls unbooked"
          accent="amber"
          total={kpis.recalls.unbooked}
          href="/fleet?tab=recalls"
          rows={wl.recallsUnbooked.map((r) => ({ plate: plateOf(r), sub: joinSub(r.model, cleanCce(r.cce)), trail: r.recallDate ? fmtDate(r.recallDate) : 'Recall', trailTone: 'warning' as StatusTone }))}
        />
        <WorklistCard
          title="AVP overdue"
          accent="amber"
          total={kpis.avp.overdue}
          href="/fleet?tab=avp"
          rows={wl.avpOverdue.map((r) => ({ plate: plateOf(r), sub: joinSub(r.customer, cleanCce(r.cce)), trail: overdueText(r.days), trailTone: overdueTone(r.days) }))}
        />
        <WorklistCard
          title="LTA overdue"
          accent="red"
          total={kpis.lta.overdue}
          href="/fleet?tab=lta-inspection"
          rows={wl.ltaOverdue.map((r) => ({ plate: plateOf(r), sub: joinSub(r.model), trail: overdueText(r.days), trailTone: overdueTone(r.days) }))}
        />
      </div>
    </section>
  );
}

function ComplianceBars({ kpis }: { kpis: Kpis }) {
  const bars = [
    {
      label: 'LTA inspection status',
      levels: [
        { name: 'OK', value: kpis.lta.ok, color: CHART.emerald },
        { name: 'Due soon', value: kpis.lta.dueSoon, color: CHART.amber },
        { name: 'Overdue', value: kpis.lta.overdue, color: CHART.red },
      ],
    },
    {
      label: 'Servicing alerts',
      levels: [
        { name: 'Not due', value: kpis.servicing.notDue, color: CHART.emerald },
        { name: 'Due soon', value: kpis.servicing.dueSoon, color: CHART.amber },
        { name: 'Servicing due', value: kpis.servicing.servicingDue, color: CHART.orange },
        { name: 'Overdue', value: kpis.servicing.overdue, color: CHART.red },
      ],
    },
    {
      label: 'VEP installation',
      levels: [
        { name: 'Completed', value: kpis.vep.completed, color: CHART.emerald },
        { name: 'Need install', value: kpis.vep.needInstall, color: CHART.amber },
        { name: 'Other', value: Math.max(0, kpis.vep.total - kpis.vep.completed - kpis.vep.needInstall), color: CHART.neutral },
      ],
    },
  ];
  const hasData = bars.some((b) => b.levels.some((l) => l.value > 0));
  return (
    <div className="space-y-4 rounded-xl border border-neutral-200 bg-surface-raised p-4">
      <h3 className="text-sm font-semibold text-ink">Compliance</h3>
      {hasData
        ? bars.map((b) => <AlertBar key={b.label} label={b.label} levels={b.levels} />)
        : <EmptyState compact bare title="No compliance data" />}
    </div>
  );
}

/* ── CCE workload + compliance bars ── */
export function AccountabilitySection({ kpis, cceWorkload }: { kpis: Kpis; cceWorkload: DashboardData['charts']['cceWorkload'] }) {
  return (
    <section className="space-y-3">
      <SectionTitle title="CCE workload and compliance" />
      {/* items-start: each card sizes to its own content — no stretched blank area. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-surface-raised p-4">
          <h3 className="mb-3 text-sm font-semibold text-ink">Vehicles per CCE <span className="font-normal text-neutral-500">· ranked by overdue burden</span></h3>
          <CceWorkload rows={cceWorkload} />
        </div>
        <ComplianceBars kpis={kpis} />
      </div>
    </section>
  );
}

/* ── Accidents: one line, the detail lives on /accidents ── */
export function AccidentSummarySection({ accidents }: { accidents: Kpis['accidents'] }) {
  const n = accidents.active;
  return (
    <p className="flex flex-wrap items-center gap-x-2 rounded-xl border border-neutral-200 bg-surface-raised px-4 py-3 text-sm text-neutral-700">
      <span>
        <span className="font-semibold tabular-nums text-ink">{n.toLocaleString('en-SG')}</span> active {n === 1 ? 'accident' : 'accidents'}
        {accidents.longStay > 0 && <span className="text-neutral-500"> · {accidents.longStay} over 30 days in workshop</span>}
        {n > 0 && <span className="text-neutral-500"> · avg {accidents.avgDaysInWs} days in workshop</span>}
      </span>
      <Link href="/accidents" className="font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
        View →
      </Link>
    </p>
  );
}
