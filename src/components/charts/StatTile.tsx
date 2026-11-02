'use client';

export interface StatTileProps {
  label: string;
  value: string | number;
  sub?: string;
  accent?: 'charcoal' | 'red' | 'amber' | 'green';
  href?: string;
}

// Accent → value text color + left-bar fill. Mirrors FleetDashboard HealthStat.
const ACCENT_MAP: Record<NonNullable<StatTileProps['accent']>, { v: string; bar: string }> = {
  charcoal: { v: 'text-ink', bar: 'bg-ink' },
  red: { v: 'text-[var(--status-danger-fg)]', bar: 'bg-red-500' },
  amber: { v: 'text-[var(--status-warning-fg)]', bar: 'bg-amber-500' },
  green: { v: 'text-[var(--status-success-fg)]', bar: 'bg-emerald-500' },
};

// ── StatTile — accent-bar hero stat ───────────────────────────────────────
// New component generalizing FleetDashboard's HealthStat. Larger, opinionated
// hero figure with a semantic accent bar — distinct from the compact StatCard.
// Optional href makes the whole tile a focusable link.
export default function StatTile({ label, value, sub, accent = 'charcoal', href }: StatTileProps) {
  const accentMap = ACCENT_MAP[accent];
  const displayValue = typeof value === 'number' ? value.toLocaleString() : value;
  const inner = (
    <>
      <span className={`absolute inset-y-0 left-0 w-1 ${accentMap.bar}`} aria-hidden />
      <p className="signature-label text-2xs font-semibold uppercase tracking-label text-neutral-500">{label}</p>
      <p className={`signature-value mt-1 text-3xl font-bold leading-none ${accentMap.v} tabular-nums`}>{displayValue}</p>
      {sub && <p className="signature-detail mt-1.5 text-xs text-neutral-500">{sub}</p>}
    </>
  );
  const base = 'signature-stat relative overflow-hidden rounded-xl border border-neutral-200 bg-surface-raised pl-5 pr-4 py-4';
  return href ? (
    <a href={href} data-tone={accent} className={`${base} block transition-all hover:-translate-y-0.5 hover:shadow-md hover:border-[var(--status-warning-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}>{inner}</a>
  ) : (
    <div className={base} data-tone={accent}>{inner}</div>
  );
}
