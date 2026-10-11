'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { CAT_PALETTE } from '@/components/charts';
import type { JobRow } from '@/lib/managementDashboard/types';

const CATEGORY_COLOR: Record<JobRow['category'], string> = {
  DETAILING: CAT_PALETTE[1],
  RECOVERY: CAT_PALETTE[0],
};

/** The jobs behind one expanded day row. */
export default function JobRowsList({ rows }: { rows: JobRow[] }) {
  if (rows.length === 0) {
    return <p className="px-4 py-3 text-xs text-neutral-400">No job detail captured for this period.</p>;
  }

  return (
    <ul className="divide-y divide-[var(--color-warm-border)]" role="list">
      {rows.map((row) => (
        // Below 2xl the CCE stacks under the company so the company keeps its width.
        <li key={row.id} className="grid gap-x-4 gap-y-1 px-4 py-2.5 text-xs sm:grid-cols-[9rem_6rem_minmax(0,1fr)_minmax(8rem,12rem)] sm:items-center 2xl:grid-cols-[10rem_7rem_1fr_9rem_auto]">
          <span className="flex items-center gap-2 font-semibold text-charcoal">
            <span className="size-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[row.category] }} aria-hidden />
            <span className="truncate" title={row.ref ?? undefined}>{row.ref ?? '—'}</span>
          </span>
          <span className="truncate tabular-nums text-charcoal" title={row.vehicle ?? undefined}>{row.vehicle ?? '—'}</span>
          <span className="flex min-w-0 flex-col gap-y-1 2xl:contents">
            <span className="truncate text-neutral-500" title={row.company ?? undefined}>{row.company ?? '—'}</span>
            <span className="truncate text-neutral-500" title={row.cce ?? undefined}>{row.cce ?? 'Unassigned'}</span>
          </span>
          <span className="flex flex-wrap items-center gap-1 sm:justify-end">
            {row.crew.map((member) => (
              <span key={member} className="rounded-sm bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-600">{member}</span>
            ))}
            <StatusBadge status={row.status ?? 'PENDING'} size="sm" />
          </span>
        </li>
      ))}
    </ul>
  );
}
