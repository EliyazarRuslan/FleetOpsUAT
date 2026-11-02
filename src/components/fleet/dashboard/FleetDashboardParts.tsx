'use client';

import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import type { DashboardData } from './types';
import { CspDiv, CspSpan } from '@/components/security/Csp';


// ── Section header — eyebrow + title for clear hierarchy ───────────────
export function SectionHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="text-3xs font-bold uppercase tracking-[0.14em] text-[var(--status-warning-fg)]">{eyebrow}</p>
        <h2 className="mt-0.5 text-lg font-bold text-ink">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ── Hero health stat — large figure, semantic accent ───────────────────
export function HealthStat({ label, value, sub, accent = 'charcoal', href }: {
  label: string; value: number | string; sub?: string;
  accent?: 'charcoal' | 'red' | 'amber' | 'green'; href?: string;
}) {
  const accentMap = {
    charcoal: { v: 'text-ink', bar: 'bg-ink' },
    red: { v: 'text-[var(--status-danger-fg)]', bar: 'bg-red-500' },
    amber: { v: 'text-[var(--status-warning-fg)]', bar: 'bg-amber-500' },
    green: { v: 'text-[var(--status-success-fg)]', bar: 'bg-emerald-500' },
  }[(value === 0 || value === '0') && (accent === 'red' || accent === 'amber') ? 'charcoal' : accent];
  const inner = (
    <>
      <span className={`absolute inset-y-0 left-0 w-1 ${accentMap.bar}`} aria-hidden />
      <p className="signature-label text-2xs font-semibold uppercase tracking-label text-neutral-500">{label}</p>
      <p className={`signature-value mt-1 text-3xl font-bold leading-none ${accentMap.v}`}>{value}</p>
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

// ── Worklist card — actionable list of at-risk vehicles ────────────────
export interface WorklistRow { plate: string; sub: string; trail: string; trailTone: StatusTone }
export function WorklistCard({ title, accent, total, rows, href }: {
  title: string; accent: 'red' | 'amber'; total: number; rows: WorklistRow[]; href: string;
}) {
  const headTone = total === 0 ? 'bg-neutral-50 text-neutral-600 border-neutral-200' : accent === 'red'
    ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)]'
    : 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]';
  const allClear = total === 0;
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-surface-raised">
      <div className={`flex items-center justify-between border-b px-4 py-2.5 ${headTone}`}>
        <span className="text-xs font-bold uppercase tracking-label">{title}</span>
        <span className="rounded-full bg-surface-raised/70 px-2 py-0.5 text-xs font-bold">{total}</span>
      </div>
      {allClear ? (
        <div className="flex flex-1 items-center justify-center gap-2 px-4 py-8 text-xs text-[var(--status-success-fg)]">
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
          All clear
        </div>
      ) : (
        <>
          <ul className="divide-y divide-neutral-100">
            {rows.map((r) => (
              <li key={`${r.plate}-${r.sub}`} className="flex items-center gap-3 px-4 py-2">
                <span className="font-mono text-xs font-bold text-ink">{r.plate}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-neutral-500" title={r.sub}>{r.sub}</span>
                <StatusBadge tone={r.trailTone} size="sm" className="shrink-0 rounded-md">{r.trail}</StatusBadge>
              </li>
            ))}
          </ul>
          {total > rows.length && (
            <a href={href} className="mt-auto block border-t border-neutral-100 px-4 py-2 text-center text-xs font-semibold text-[var(--status-warning-fg)] transition-colors hover:bg-[var(--status-warning-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
              View all {total} →
            </a>
          )}
        </>
      )}
    </div>
  );
}

export function AlertBar({ label, levels }: { label: string; levels: { name: string; value: number; color: string }[] }) {
  const total = levels.reduce((s, l) => s + l.value, 0);
  if (total === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-ink">{label}</span>
        <span className="text-xs text-neutral-500">{total} total</span>
      </div>
      <div className="flex h-5 w-full overflow-hidden rounded-full bg-neutral-100">
        {levels.map((l) => {
          const pct = (l.value / total) * 100;
          if (pct === 0) return null;
          return (
            <CspDiv
              key={l.name}
              className="relative flex items-center justify-center text-xs font-bold text-white"
              style={{ width: `${pct}%`, backgroundColor: l.color, minWidth: l.value > 0 ? 24 : 0 }}
              title={`${l.name}: ${l.value}`}
            >
              {l.value}
            </CspDiv>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
        {levels.map((l) => (
          <span key={l.name} className="flex items-center gap-1 text-xs text-neutral-500">
            <CspSpan className="inline-block size-2 rounded-full" style={{ backgroundColor: l.color }} />
            {l.name} ({l.value})
          </span>
        ))}
      </div>
    </div>
  );
}

// ── CCE workload — accountability lens, ranked by overdue burden ───────
export function CceWorkload({ rows }: { rows: DashboardData['charts']['cceWorkload'] }) {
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
            <span className="w-28 shrink-0 truncate text-xs font-semibold text-ink" title={String(r.cce)}>{r.cce}</span>
            <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-neutral-100">
              <CspDiv className="h-full rounded-md bg-charcoal/80" style={{ width: `${(vehicles / maxVehicles) * 100}%` }} />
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
