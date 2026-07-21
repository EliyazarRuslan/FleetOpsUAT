'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarList, Donut, StatTile, statusColor } from '@/components/charts';
import ExportButton from '@/components/ui/ExportButton';
import { formatCurrency } from '@/lib/utils';
import { useDashboardFilters } from './FilterContext';
import type { AdminPayload, ApiResponse } from '@/server/dashboards/types';

// ── Pipeline ordering ─────────────────────────────────────────────────────
// Bill lifecycle is a funnel, not an alphabetical list. We render statuses in
// flow order and tuck any unexpected/terminal statuses (REJECTED, CANCELLED)
// after the happy path so they never reorder the funnel.
const BILL_PIPELINE = ['DRAFT', 'SUBMITTED', 'APPROVED', 'BILLED', 'PAID'] as const;
const CHARGE_PIPELINE = ['DRAFT', 'PENDING', 'PENDING_APPROVAL', 'APPROVED', 'BILLED', 'REJECTED'] as const;

// Claims statuses that are NOT terminal — i.e. still "open" work in flight.
const CLAIM_TERMINAL = new Set(['CLOSED', 'PAID', 'REJECTED', 'CANCELLED', 'COMPLETED']);

// Warm gold for the bill funnel — brand-deep so the funnel reads as the
// primary editorial element, distinct from the semantic claims donut.
const FUNNEL_GOLD = 'var(--color-primary-dark)';

// Aging red-ramp — older buckets escalate from warm amber to alarm red.
const AGING_BUCKETS = [
  { key: 'd0_7', label: '0–7 days', color: 'var(--status-success-fg)' },
  { key: 'd8_30', label: '8–30 days', color: 'var(--color-warning)' },
  { key: 'd31_60', label: '31–60 days', color: 'var(--color-primary-dark)' },
  { key: 'd60p', label: '60+ days', color: 'var(--status-danger-fg)' },
] as const;

interface OrderedItem {
  label: string;
  count: number; // BarList sizes/labels off `count`; we feed it monetary value.
}

/** Order a {label,…} list by a pipeline, appending any unlisted labels last. */
function orderByPipeline<T extends { label: string }>(
  items: readonly T[],
  pipeline: readonly string[],
): T[] {
  const rank = new Map(pipeline.map((s, i) => [s, i]));
  return items
    .toSorted((a, b) => {
      const ra = rank.get(a.label) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.label) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb || a.label.localeCompare(b.label);
    });
}

// ── Section header — eyebrow + title for clear hierarchy ────────────────────
function SectionHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600">{eyebrow}</p>
        <h2 className="mt-0.5 text-lg font-bold text-charcoal">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ── Panel — warm card shell for a chart cluster ─────────────────────────────
function Panel({ title, hint, children, className = '' }: {
  title: string; hint?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={`rounded-xl border border-neutral-200 bg-white p-4 ${className}`}>
      <p className="mb-3 text-xs font-semibold text-charcoal">
        {title}
        {hint && <span className="ml-1 font-normal text-neutral-400">· {hint}</span>}
      </p>
      {children}
    </div>
  );
}

// ── Aging ramp — stacked compliance bar + ranked rows (reuses FleetDashboard
// AlertBar idea, escalating red ramp for older receivables). ──────────────────
function AgingRamp({ aging }: { aging: AdminPayload['aging'] }) {
  const rows = AGING_BUCKETS.map((b) => ({ ...b, value: aging[b.key] }));
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = Math.max(...rows.map((r) => r.value), 1);

  if (total === 0) {
    return <div className="flex h-[120px] items-center justify-center text-xs text-neutral-400">No outstanding bills</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-neutral-100" role="img"
        aria-label={`Receivables aging: ${rows.map((r) => `${r.value} at ${r.label}`).join(', ')}`}>
        {rows.map((r) => {
          const pct = (r.value / total) * 100;
          if (pct === 0) return null;
          return (
            <div key={r.key} className="flex items-center justify-center text-[10px] font-bold text-white"
              style={{ width: `${pct}%`, backgroundColor: r.color, minWidth: r.value > 0 ? 22 : 0 }}
              title={`${r.label}: ${r.value}`}>
              {r.value}
            </div>
          );
        })}
      </div>
      <ul role="list" className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.key}>
            <dl className="flex items-center justify-between text-sm">
              <dt className="flex items-center gap-2 font-medium text-charcoal">
                <span className="size-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
                {r.label}
              </dt>
              <dd className="text-neutral-500 tabular-nums">{r.value}</dd>
            </dl>
            <div className="mt-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
              <div className="h-2 w-full origin-left rounded-full transition-transform"
                style={{ transform: `scaleX(${r.value / max})`, background: r.color }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AdminDashboard() {
  const { filters } = useDashboardFilters();
  const { from, to } = filters;

  const { data, isPending, isError, refetch, isFetching } = useQuery<ApiResponse<AdminPayload>>({
    queryKey: ['dash-admin', { from, to }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const res = await fetch(`/api/dashboards/admin?${params.toString()}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: ApiResponse<AdminPayload>;
      try {
        json = (await res.json()) as ApiResponse<AdminPayload>;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const payload = data?.data;

  // ── Derived hero figures + ordered funnels ────────────────────────────────
  const derived = useMemo(() => {
    if (!payload) return null;
    const { billsByStatus, claimsByStatus, chargesByStatus } = payload;

    const totalBillValue = billsByStatus.reduce((s, b) => s + b.value, 0);
    const outstandingValue = billsByStatus
      .filter((b) => b.label !== 'PAID')
      .reduce((s, b) => s + b.value, 0);
    const openClaims = claimsByStatus
      .filter((c) => !CLAIM_TERMINAL.has(c.label))
      .reduce((s, c) => s + c.count, 0);

    // Funnel bars: feed monetary value through `count` so BarList sizes by $.
    const billFunnel: OrderedItem[] = orderByPipeline(billsByStatus, BILL_PIPELINE)
      .map((b) => ({ label: b.label, count: b.value }));
    const chargeBars: OrderedItem[] = orderByPipeline(chargesByStatus, CHARGE_PIPELINE)
      .map((c) => ({ label: c.label, count: c.value }));

    return { totalBillValue, outstandingValue, openClaims, billFunnel, chargeBars };
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); helpers/pipelines are module-scope, memo recomputes when `payload` ref changes
  }, [payload]);

  // ── States ────────────────────────────────────────────────────────────────
  if (isPending) {
    return (
      <div className="space-y-8 p-4 md:p-6" aria-busy="true">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-64 animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !payload || !derived) {
    return (
      <div className="flex flex-col items-center gap-3 p-12 text-center">
        <p className="text-sm text-red-600">Failed to load the admin dashboard.</p>
        <button type="button" onClick={() => refetch()}
          className="rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-charcoal transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
          Retry
        </button>
      </div>
    );
  }

  const { totalBillValue, outstandingValue, openClaims, billFunnel, chargeBars } = derived;
  const hasBills = billFunnel.some((b) => b.count > 0);
  const hasClaims = payload.claimsByStatus.length > 0 && payload.claimsByStatus.some((c) => c.count > 0);
  const hasCharges = chargeBars.some((c) => c.count > 0);
  const isEmpty = !hasBills && !hasClaims && !hasCharges;

  return (
    <div className={`space-y-8 bg-[var(--color-muted-bg,#fafaf9)] p-4 md:p-6 ${isFetching ? 'opacity-95 transition-opacity' : ''}`}>
      {/* ── Hero band ── */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow="Finance & Admin"
          title="Billing Overview"
          action={
            <ExportButton
              items={[
                { type: 'customer-bills', label: 'bills report' },
                { type: 'customer-claims', label: 'claims report' },
              ]}
            />
          }
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Total Bill Value" value={formatCurrency(totalBillValue)} sub="all bills, every status" accent="charcoal" />
          <StatTile label="Outstanding" value={formatCurrency(outstandingValue)} sub="not yet paid" accent={outstandingValue > 0 ? 'amber' : 'green'} />
          <StatTile label="Avg Approve Time" value={`${payload.avgApproveHrs}h`} sub="submit → approve" accent="charcoal" />
          <StatTile label="Open Claims" value={openClaims} sub="in flight, non-terminal" accent={openClaims > 0 ? 'amber' : 'green'} />
        </div>
      </section>

      {isEmpty ? (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-neutral-300 bg-white px-6 py-16 text-center">
          <p className="text-sm font-semibold text-charcoal">No billing activity</p>
          <p className="text-xs text-neutral-500">There are no bills, claims, or charges to summarise yet.</p>
        </div>
      ) : (
        <>
          {/* ── Bill lifecycle funnel + aging — editorial split, funnel leads ── */}
          <section className="space-y-3">
            <SectionHeader eyebrow="Receivables" title="Bill Lifecycle & Aging" />
            <div className="grid gap-4 lg:grid-cols-5">
              {/* Funnel takes the wider column — it is the headline story. */}
              <Panel title="Bill funnel" hint="value by stage · Draft → Paid" className="lg:col-span-3">
                {hasBills ? (
                  <BarList items={billFunnel} valueFormat={formatCurrency} colorFn={() => FUNNEL_GOLD} />
                ) : (
                  <div className="flex h-[120px] items-center justify-center text-xs text-neutral-400">No bills in range</div>
                )}
              </Panel>
              <Panel title="Receivables aging" hint="older = redder" className="lg:col-span-2">
                <AgingRamp aging={payload.aging} />
              </Panel>
            </div>
          </section>

          {/* ── Claims funnel + charges status ── */}
          <section className="space-y-3">
            <SectionHeader eyebrow="Pipeline" title="Claims & Charges" />
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Claims by status">
                {hasClaims ? (
                  <Donut items={payload.claimsByStatus} colorFn={statusColor} centerLabel="CLAIMS" />
                ) : (
                  <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">No claims in range</div>
                )}
              </Panel>
              <Panel title="Charges by status" hint="value by stage">
                {hasCharges ? (
                  <BarList items={chargeBars} valueFormat={formatCurrency} colorFn={statusColor} />
                ) : (
                  <div className="flex h-[120px] items-center justify-center text-xs text-neutral-400">No charges in range</div>
                )}
              </Panel>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
