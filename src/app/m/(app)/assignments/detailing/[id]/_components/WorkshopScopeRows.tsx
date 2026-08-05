import { cn } from '@/lib/utils';
import type { MobileWorkshopPair } from '@/lib/mobile/types';

interface WorkshopScopeRowsProps {
  pairs: MobileWorkshopPair[];
}

/**
 * Read-only mirror of the planner's Workshop & Job Scope rows — the mobile
 * form shows the same workshop + scope pairs the CCE keyed in, with the same
 * amber (failed) / green (completed) row washes. Pairs assigned to the
 * calling CCR are highlighted with a gold "You" pill.
 */
export default function WorkshopScopeRows({ pairs }: WorkshopScopeRowsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-th">Workshop &amp; Job Scope</span>
      {pairs.map((p, i) => (
        <div
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- pairs are positional server data; no reorder/filter on mobile, list is read-only
          key={i}
          className={cn(
            'flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2.5',
            p.unsuccessful && 'border-[color:var(--status-warning-fg)]/30 bg-[var(--status-warning-bg)]',
            !p.unsuccessful && p.completed && 'border-[color:var(--status-success-fg)]/30 bg-[var(--status-success-bg)]',
            p.mine && !p.unsuccessful && !p.completed && 'border-[var(--color-primary)]/40',
          )}
        >
          {p.workshop && (
            <span className="shrink-0 rounded-md bg-neutral-100 px-2 py-1 text-[10px] font-extrabold uppercase tracking-label text-neutral-600">
              {p.workshop}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-sm text-neutral-900">
            {p.scope || '—'}
          </span>
          {p.mine && (
            <span className="shrink-0 rounded-md bg-[var(--color-primary)]/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-label text-charcoal">
              You
            </span>
          )}
          {p.unsuccessful ? (
            <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-label text-[var(--status-warning-fg)]">
              Failed
            </span>
          ) : p.completed ? (
            <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-label text-[var(--status-success-fg)]">
              Completed
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
