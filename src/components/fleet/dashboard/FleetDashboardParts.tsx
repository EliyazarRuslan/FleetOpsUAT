'use client';

import { fmtNumber } from '@/lib/format/number';
import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { cceLabel, cleanCce } from '../cceDisplay';
import type { DashboardData } from './types';
import { CspDiv, CspSpan } from '@/components/security/Csp';


/** Plain section heading with an optional right-aligned action. */
export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flat-gutter flex items-end justify-between gap-3 pb-2 pt-3">
      <h2 className="section-title">{title}</h2>
      {action}
    </div>
  );
}

// ── Worklist card — actionable list of at-risk vehicles ────────────────
export interface WorklistRow { plate: string; sub: string; trail: string; trailTone: StatusTone }
export function WorklistCard({ title, accent, total, rows, href }: {
  title: string; accent: 'red' | 'amber'; total: number; rows: WorklistRow[]; href: string;
}) {

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-3 py-2.5 sm:px-4">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {total > 0
          ? <StatusBadge tone={accent === 'red' ? 'danger' : 'warning'} size="sm">{fmtNumber(total)}</StatusBadge>
          : <span className="text-xs tabular-nums text-neutral-500">0</span>}
      </div>
      {total === 0 ? (
        <EmptyState compact bare tone="success" title="All clear" />
      ) : (
        <>
          <ul className="divide-y divide-neutral-100">
            {rows.map((r) => (
              <li key={`${r.plate}-${r.sub}`} className="flex items-center gap-3 px-3 py-2 text-sm sm:px-4">
                <span className="whitespace-nowrap font-semibold tabular-nums text-ink">{r.plate}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-neutral-500" title={r.sub}>{r.sub}</span>
                <StatusBadge tone={r.trailTone} size="sm">{r.trail}</StatusBadge>
              </li>
            ))}
          </ul>
          {total > rows.length && (
            <Link href={href} className="mt-auto block border-t border-neutral-100 px-3 py-2 sm:px-4 text-center text-xs font-semibold text-[var(--color-primary-accessible)] transition-colors hover:bg-[var(--status-warning-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
              View all {fmtNumber(total)} →
            </Link>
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
        <span className="text-sm font-medium text-ink">{label}</span>
        <span className="text-xs tabular-nums text-neutral-500">{fmtNumber(total)} total</span>
      </div>
      <div className="flex h-5 w-full overflow-hidden rounded-sm bg-neutral-100">
        {levels.map((l) => {
          const pct = (l.value / total) * 100;
          if (pct === 0) return null;
          return (
            <CspDiv
              key={l.name}
              className="relative flex items-center justify-center text-xs font-semibold tabular-nums text-white"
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

function CceBadges({ critical, due }: { critical: number; due: number }) {
  return (
    <div className="flex min-w-28 shrink-0 justify-end gap-1.5">
      {critical > 0 && <StatusBadge tone="danger" size="sm">{critical} critical</StatusBadge>}
      {due - critical > 0 && <StatusBadge tone="warning" size="sm">{due - critical} due</StatusBadge>}
      {due === 0 && <StatusBadge tone="success" size="sm">OK</StatusBadge>}
    </div>
  );
}

// ── CCE workload — accountability lens, ranked by overdue burden ───────
export function CceWorkload({ rows }: { rows: DashboardData['charts']['cceWorkload'] }) {
  const ranked = rows
    .toSorted((a, b) => (Number(b.svcCritical) - Number(a.svcCritical)) || (Number(b.vehicles) - Number(a.vehicles)))
    .slice(0, 10);
  const maxVehicles = Math.max(1, ...ranked.map((r) => Number(r.vehicles)));
  if (ranked.length === 0) return <EmptyState compact bare title="No CCE assignments" />;
  return (
    <ul className="space-y-2.5">
      {ranked.map((r) => {
        const vehicles = Number(r.vehicles);
        const name = cceLabel(r.cce);
        return (
          <li key={String(r.cce)} className="flex items-center gap-3">
            <span className={`w-32 shrink-0 truncate text-sm ${cleanCce(r.cce) ? 'font-medium text-ink' : 'text-neutral-500'}`} title={name}>{name}</span>
            <div className="h-4 flex-1 overflow-hidden rounded bg-neutral-100">
              <CspDiv className="h-full rounded bg-neutral-500" style={{ width: `${(vehicles / maxVehicles) * 100}%` }} />
            </div>
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-neutral-600">{vehicles}</span>
            <CceBadges critical={Number(r.svcCritical)} due={Number(r.svcOverdue)} />
          </li>
        );
      })}
    </ul>
  );
}
