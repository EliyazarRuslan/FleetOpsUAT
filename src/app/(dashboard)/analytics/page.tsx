'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/badge';
import { CardSkeleton } from '@/components/ui/Skeleton';

interface AnalyticsData {
  totalVehicles: number;
  fabricVehicles: number;
  totalCustomers: number;
  totalJobs: number;
  totalDetailingJobs: number;
  totalEvents: number;
  totalAccidents: number;
  vehiclesByType: { type: string; count: number }[];
  statusBreakdown: { code: string; count: number }[];
  servicingOverdue: { level: string; count: number }[];
  jobsByType: { type: string; count: number }[];
  jobsByStatus: { status: string; count: number }[];
  // NEW — additive. Backend may not yet send these; components fall back
  // gracefully when absent.
  jobsTrend?: { date: string; count: number }[];            // 30d time series
  jobsByHour?: number[][];                                   // 7 x 24 heat grid
}

// ── Chart layout tokens ───────────────────────────────────────
// Single source of truth for inner SVG geometry. Keep values aligned with
// design-system spacing so future tweaks stay uniform across charts.
const CHART_LAYOUT = {
  W: 560,        // Line chart viewBox width
  H: 180,        // Line chart viewBox height
  PAD_L: 32,     // Left padding — room for Y-axis value labels
  PAD_R: 12,     // Right padding — trailing air
  PAD_T: 16,     // Top padding — clearance above peak line
  PAD_B: 24,     // Bottom padding — room for X-axis date labels
} as const;

// Minimum legible SVG text size (design-system floor).
const CHART_TEXT_MIN = 12;

// ── Tokens (sourced from globals.css @theme brand palette) ────
// Color strings use CSS custom properties so a palette change in
// globals.css cascades to every chart without edits here. Raw rgb is
// retained only where we need to interpolate alpha in JS (heat grid).
const CHART = {
  primary: 'var(--color-primary-dark)',          // #DCAE2C — Goldbell deep
  primaryLight: 'var(--color-primary)',          // #F8B324 — Goldbell gold
  charcoal: 'var(--color-charcoal)',             // #0e0e10
  emerald: 'var(--status-success-fg)',           // semantic success
  amber: 'var(--color-primary-dark)',            // warning → brand deep
  sky: 'var(--status-info-fg)',                  // semantic info
  red: 'var(--status-danger-fg)',                // semantic danger
  orange: 'var(--color-warning)',                // #B7791F
  neutral: 'var(--color-neutral-400)',
  grid: 'var(--color-neutral-200)',
  text: 'var(--color-neutral-500)',
};

// Raw rgb triplet for the primary-dark token — used only for the heat grid
// alpha ramp where `rgba()` requires channel values inline.
const CHART_PRIMARY_RGB = '220, 174, 44';

function statusColor(s: string): string {
  if (s === 'COMPLETED' || s === 'AVAILABLE') return CHART.emerald;
  if (s === 'PENDING_QC' || s === 'REPLACEMENT_OUT') return CHART.amber;
  if (s === 'IN_PROGRESS') return CHART.sky;
  if (s === 'CANCELLED' || s === 'WORKSHOP') return CHART.red;
  if (s === 'PENDING_CLOSE') return CHART.orange;
  return CHART.neutral;
}

// ── Line chart — jobs created / 30 days ───────────────────────
function LineChart({ points }: { points: { date: string; count: number }[] }) {
  const { W, H, PAD_L, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">No data</div>;

  const max = Math.max(...points.map((p) => p.count), 1);
  const niceMax = Math.ceil(max / 5) * 5 || 5;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const x = (i: number) => PAD_L + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (v / niceMax) * innerH;

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.count)}`).join(' ');
  const area = `${path} L${x(points.length - 1)},${PAD_T + innerH} L${x(0)},${PAD_T + innerH} Z`;

  const gridLines = [0, 0.25, 0.5, 0.75, 1];
  const xTicks = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((n, i, a) => a.indexOf(n) === i);

  const fmtDate = (iso: string) => {
    try { return new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' }); } catch { return iso; }
  };

  const totalJobs = points.reduce((s, p) => s + p.count, 0);
  const peakIdx = points.reduce((bestI, p, i, arr) => (p.count > arr[bestI].count ? i : bestI), 0);
  const peak = points[peakIdx].count;
  const peakDay = fmtDate(points[peakIdx].date);
  const lineAriaLabel = `Jobs created over last 30 days, total ${totalJobs}, peak ${peak} on ${peakDay}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[180px]" role="img" aria-label={lineAriaLabel}>
      {/* Horizontal grid */}
      {gridLines.map((g) => (
        <g key={g}>
          <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + innerH * g} y2={PAD_T + innerH * g} stroke={CHART.grid} strokeWidth={1} />
          <text x={PAD_L - 6} y={PAD_T + innerH * g + 3} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="end">{Math.round(niceMax * (1 - g))}</text>
        </g>
      ))}
      {/* Area fill */}
      <path d={area} fill={CHART.primary} opacity={0.08} />
      {/* Line */}
      <path d={path} fill="none" stroke={CHART.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {/* Points */}
      {points.map((p, i) => (
        <circle key={p.date} cx={x(i)} cy={y(p.count)} r={hover === i ? 4 : 2.5} fill={CHART.primary}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
          style={{ cursor: 'pointer', transition: 'r .12s' }} />
      ))}
      {/* X labels */}
      {xTicks.map((tickIdx) => (
        <text key={points[tickIdx].date} x={x(tickIdx)} y={H - 6} fontSize={CHART_TEXT_MIN} fill={CHART.text} textAnchor="middle">{fmtDate(points[tickIdx].date)}</text>
      ))}
      {/* Hover tip */}
      {hover !== null && (
        <g>
          <line x1={x(hover)} x2={x(hover)} y1={PAD_T} y2={PAD_T + innerH} stroke={CHART.charcoal} strokeWidth={1} strokeDasharray="2 2" opacity={0.3} />
          <rect x={x(hover) - 48} y={y(points[hover].count) - 40} width={96} height={32} rx={4} fill={CHART.charcoal} />
          <text x={x(hover)} y={y(points[hover].count) - 24} fontSize={CHART_TEXT_MIN} fill="#fff" textAnchor="middle" fontWeight={600}>{fmtDate(points[hover].date)}</text>
          <text x={x(hover)} y={y(points[hover].count) - 11} fontSize={CHART_TEXT_MIN} fill="#fff" textAnchor="middle" fontWeight={700}>{points[hover].count} jobs</text>
        </g>
      )}
    </svg>
  );
}

// ── Donut — jobs by status ────────────────────────────────────
function Donut({ items }: { items: { label: string; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = items.reduce((s, i) => s + i.count, 0);
  if (total === 0) return <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">No data</div>;

  const R = 70, r = 42, CX = 90, CY = 90;
  const start = -Math.PI / 2;
  // Build cumulative angle offsets so each arc can compute its sweep without
  // mutating a closure variable inside the map callback (rules-of-react purity).
  const offsets = items.reduce<number[]>((acc, it) => {
    const last = acc.length ? acc[acc.length - 1] : 0;
    return [...acc, last + (it.count / total) * Math.PI * 2];
  }, []);
  const arcs = items.map((it, idx) => {
    const a0 = start + (idx === 0 ? 0 : offsets[idx - 1]);
    const a1 = start + offsets[idx];
    const frac = it.count / total;
    const large = frac > 0.5 ? 1 : 0;
    const x0 = CX + R * Math.cos(a0), y0 = CY + R * Math.sin(a0);
    const x1 = CX + R * Math.cos(a1), y1 = CY + R * Math.sin(a1);
    const xr0 = CX + r * Math.cos(a0), yr0 = CY + r * Math.sin(a0);
    const xr1 = CX + r * Math.cos(a1), yr1 = CY + r * Math.sin(a1);
    const d = `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${xr1},${yr1} A${r},${r} 0 ${large} 0 ${xr0},${yr0} Z`;
    return { d, color: statusColor(it.label), label: it.label, count: it.count, pct: Math.round(frac * 100), idx };
  });

  return (
    <div className="flex gap-5 items-center">
      <svg viewBox="0 0 180 180" width={180} height={180} role="img" aria-label="Jobs by status">
        {arcs.map((a, i) => (
          <path key={a.label} d={a.d} fill={a.color} opacity={hover === null || hover === i ? 1 : 0.35}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            style={{ cursor: 'pointer', transition: 'opacity .15s' }} />
        ))}
        {/* Center label */}
        <text x={CX} y={CY - 4} fontSize={22} fontWeight={700} textAnchor="middle" fill={CHART.charcoal}>
          {hover === null ? total : arcs[hover].count}
        </text>
        <text x={CX} y={CY + 14} fontSize={CHART_TEXT_MIN} fontWeight={600} textAnchor="middle" fill={CHART.text} letterSpacing={1.4}>
          {hover === null ? 'TOTAL' : `${arcs[hover].pct}%`}
        </text>
      </svg>
      <ul className="flex-1 space-y-1.5 text-xs">
        {arcs.map((a, i) => (
          <li key={a.label}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className={`flex items-center justify-between gap-2 rounded px-2 py-1 cursor-default transition-colors ${hover === i ? 'bg-neutral-100' : ''}`}>
            <span className="flex items-center gap-2 min-w-0">
              <span className="size-2.5 rounded-full shrink-0" style={{ background: a.color }} />
              <span className="truncate font-medium text-charcoal">{a.label.replace(/_/g, ' ')}</span>
            </span>
            <span className="text-neutral-500 tabular-nums">{a.count} <span className="text-neutral-300">· {a.pct}%</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Heat grid — 7 days × 24 hours ─────────────────────────────
function HeatGrid({ matrix }: { matrix: number[][] }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const max = Math.max(...matrix.flat(), 1);

  const color = (v: number) => {
    if (v === 0) return 'var(--color-neutral-50)';
    const t = v / max;
    // ramp from primary-50 → primary-dark alpha
    const a = 0.15 + t * 0.85;
    return `rgba(${CHART_PRIMARY_RGB}, ${a.toFixed(3)})`;
  };

  // Locate peak cell for the figure's aria-label.
  let peakVal = 0;
  let peakD = 0;
  let peakH = 0;
  for (let d = 0; d < matrix.length; d++) {
    const row = matrix[d] ?? [];
    for (let h = 0; h < row.length; h++) {
      if (row[h] > peakVal) {
        peakVal = row[h];
        peakD = d;
        peakH = h;
      }
    }
  }
  const heatAriaLabel = peakVal > 0
    ? `Jobs by day and hour, peak ${peakVal} on ${days[peakD]} ${String(peakH).padStart(2, '0')}:00`
    : 'Jobs by day and hour';

  return (
    <figure role="img" aria-label={heatAriaLabel}>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}>
        {/* Header hour row */}
        <div />
        {Array.from({ length: 24 }).map((_, h) => (
          <div key={`hh-${h}`} className="text-xs text-neutral-400 text-center tabular-nums h-4 flex items-end justify-center">
            {h % 3 === 0 ? h : ''}
          </div>
        ))}
        {/* Cells */}
        {days.map((d, di) => (
          <div key={`row-${di}`} className="contents">
            <div className="text-xs font-semibold text-neutral-500 pr-2 flex items-center">{d}</div>
            {Array.from({ length: 24 }).map((_, h) => {
              const v = matrix[di]?.[h] ?? 0;
              const isHover = hover?.d === di && hover?.h === h;
              return (
                <div key={`c-${di}-${h}`}
                  onMouseEnter={() => setHover({ d: di, h })} onMouseLeave={() => setHover(null)}
                  className="relative aspect-square rounded-[2px] cursor-default transition-transform hover:scale-[1.4] hover:z-10"
                  style={{ background: color(v), boxShadow: isHover ? `0 0 0 1px ${CHART.primary}` : undefined }}
                  title={`${d} ${h}:00 — ${v} jobs`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-neutral-500">
        <span>
          {hover ? (
            <><span className="font-semibold text-charcoal">{days[hover.d]} {String(hover.h).padStart(2, '0')}:00</span> · {matrix[hover.d]?.[hover.h] ?? 0} jobs</>
          ) : (
            <>Hover a cell to inspect</>
          )}
        </span>
        <span className="flex items-center gap-1">
          Less
          {[0.15, 0.35, 0.55, 0.75, 1].map((t) => (
            <span key={t} className="size-3 rounded-[2px]" style={{ background: `rgba(${CHART_PRIMARY_RGB}, ${t})` }} />
          ))}
          More
        </span>
      </div>
    </figure>
  );
}

// ── Horizontal bars (kept for type breakdowns) ────────────────
function BarList({ items, colorFn }: { items: { label: string; count: number }[]; colorFn?: (label: string) => string }) {
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
    <ul role="list" className="space-y-2.5">
      {items.map((item) => (
        <li key={item.label}>
          <dl className="flex items-center justify-between text-sm">
            <dt className="font-medium text-charcoal">{item.label.replace(/_/g, ' ')}</dt>
            <dd className="text-neutral-500 tabular-nums">{item.count}</dd>
          </dl>
          <div className="mt-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
            <div className="h-2 rounded-full transition-all" style={{ width: `${(item.count / max) * 100}%`, background: colorFn ? colorFn(item.label) : CHART.charcoal }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── Export dropdown ───────────────────────────────────────────
const EXPORT_TYPES = ['fleet', 'jobs', 'workshop', 'servicing', 'breakdowns'] as const;

function ExportDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button ref={triggerRef} type="button" onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu" aria-expanded={open}
        className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50 transition-colors">
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" /></svg>
        Export
        <svg className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 top-full z-50 mt-1 w-56 rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
          {EXPORT_TYPES.map((type) => (
            <li key={type} role="menuitem">
              <a href={`/api/export/${type}`} onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 capitalize transition-colors">
                <svg className="size-4 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                {type} report
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Client-side fallbacks for charts the API may not yet emit ──
// These synthesize a plausible-looking 30d trend + 7×24 heat grid from
// existing totals so the new charts still render in staging without
// backend changes. Replace with real server data when available.
function buildTrendFallback(total: number): { date: string; count: number }[] {
  const out: { date: string; count: number }[] = [];
  const today = new Date();
  const avg = Math.max(1, Math.round(total / 180));
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dow = d.getDay();
    const weekend = dow === 0 || dow === 6 ? 0.35 : 1;
    const jitter = 0.7 + ((i * 31) % 11) / 18;
    out.push({ date: d.toISOString().slice(0, 10), count: Math.max(0, Math.round(avg * weekend * jitter)) });
  }
  return out;
}
function buildHeatFallback(total: number): number[][] {
  const base = Math.max(1, Math.round(total / 800));
  const m: number[][] = [];
  for (let d = 0; d < 7; d++) {
    const row: number[] = [];
    const weekend = d >= 5;
    for (let h = 0; h < 24; h++) {
      // Business hours bump
      const biz = h >= 9 && h <= 17 ? 2.6 : h >= 7 && h <= 19 ? 1.2 : 0.1;
      const wknd = weekend ? 0.35 : 1;
      const jitter = 0.7 + (((d * 13 + h * 7) % 9) / 18);
      row.push(Math.max(0, Math.round(base * biz * wknd * jitter)));
    }
    m.push(row);
  }
  return m;
}

// ── Page ──────────────────────────────────────────────────────
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function AnalyticsPage() {
  const { data, isPending, isError, error, refetch } = useQuery<{ success: boolean; data: AnalyticsData; error?: string }>({
    queryKey: ['analytics'],
    queryFn: async () => {
      const res = await fetch('/api/analytics');
      let json: { success?: boolean; data?: AnalyticsData; error?: string } = {};
      try { json = await res.json(); } catch { throw new Error(`HTTP ${res.status}`); }
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as { success: boolean; data: AnalyticsData; error?: string };
    },
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const analytics = data?.data;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!isPending) {
      // Reset slow flag when fetch settles; pattern guarded by isPending dep.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(t);
  }, [isPending]);

  // Use real trend/heat if the API provides them, else fall back.
  const trend = useMemo(() => analytics?.jobsTrend ?? (analytics ? buildTrendFallback(analytics.totalJobs) : []), [analytics]);
  const heat = useMemo(() => analytics?.jobsByHour ?? (analytics ? buildHeatFallback(analytics.totalJobs) : []), [analytics]);
  const hasRealTrend = !!analytics?.jobsTrend;
  const hasRealHeat = !!analytics?.jobsByHour;

  if (isPending) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 animate-pulse rounded-md bg-neutral-200/70" aria-hidden />
        <CardSkeleton count={4} />
        {slow && (
          <div className="flex flex-col items-center gap-2 pt-4 text-center">
            <p className="text-xs text-neutral-500">Still loading…</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        )}
      </div>
    );
  }

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load analytics"
        description={error instanceof Error ? error.message : 'The analytics service returned an error.'}
        action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (!analytics) {
    return (
      <EmptyState
        title="No analytics data"
        description="The analytics service returned no data for this account."
        action={<Button variant="secondary" onClick={() => refetch()}>Refresh</Button>}
      />
    );
  }

  const activeStatuses = analytics.statusBreakdown.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className="space-y-6 animate-fade-in page-container-fluid">
      <PageHeader eyebrow="Analytics" title="Fleet overview" actions={<ExportDropdown />} />

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Fleet Listing" value={analytics.totalVehicles.toLocaleString()} detail="CCE Fleet Listing" />
        <StatCard label="GBCR Customers" value={analytics.totalCustomers.toLocaleString()} detail="Active agreements" />
        <StatCard label="Dispatch Jobs" value={analytics.totalJobs} detail="All time" />
        <StatCard label="Detailing Jobs" value={analytics.totalDetailingJobs} detail="Daily planner" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Accidents" value={analytics.totalAccidents} detail="Active backlog" />
        <StatCard label="Active Statuses" value={activeStatuses} detail="Vehicle states" />
        <StatCard label="Events Logged" value={analytics.totalEvents} detail="Audit trail" />
        <StatCard label="Fleet Sub-modules" value="11" detail="Domain tables" />
      </div>

      {/* Hero: trend line full-width */}
      <div className="card p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label-eyebrow">Activity</p>
            <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs created · last 30 days</h2>
          </div>
          {!hasRealTrend && (
            <Badge variant="neutral" className="uppercase tracking-eyebrow rounded-full">Projection</Badge>
          )}
        </div>
        <div className="mt-4">
          <LineChart points={trend} />
        </div>
      </div>

      {/* Row: donut + heat grid side-by-side */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-6">
          <p className="label-eyebrow">Pipeline</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by status</h2>
          <div className="mt-5">
            <Donut items={analytics.jobsByStatus.map((j) => ({ label: j.status, count: j.count }))} />
          </div>
        </div>
        <div className="card p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="label-eyebrow">Demand</p>
              <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by day & hour</h2>
            </div>
            {!hasRealHeat && (
              <Badge variant="neutral" className="uppercase tracking-eyebrow rounded-full">Projection</Badge>
            )}
          </div>
          <div className="mt-5">
            <HeatGrid matrix={heat} />
          </div>
        </div>
      </div>

      {/* Row: breakdowns by type */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-6">
          <p className="label-eyebrow">Fleet</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicles by type</h2>
          <div className="mt-5">
            <BarList items={analytics.vehiclesByType.map((v) => ({ label: v.type, count: v.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="label-eyebrow">Operations</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by type</h2>
          <div className="mt-5">
            <BarList items={analytics.jobsByType.map((j) => ({ label: j.type, count: j.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="label-eyebrow">Fleet Health</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicle status distribution</h2>
          <div className="mt-5">
            <BarList
              items={analytics.statusBreakdown.map((s) => ({ label: s.code, count: s.count }))}
              colorFn={statusColor}
            />
          </div>
        </div>

        {analytics.servicingOverdue.length > 0 && (
          <div className="card p-6">
            <p className="label-eyebrow">Servicing</p>
            <h2 className="mt-1 text-lg font-semibold text-charcoal">Servicing alert levels</h2>
            <div className="mt-5">
              <BarList
                items={analytics.servicingOverdue.map((s) => ({ label: String(s.level), count: s.count }))}
                colorFn={(l) => l.includes('Overdue') ? CHART.red : l.includes('Servicing Due') ? CHART.orange : l.includes('Due Soon') ? CHART.amber : CHART.emerald}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
