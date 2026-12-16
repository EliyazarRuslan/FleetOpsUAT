'use client';

import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { fmtDate } from '@/lib/format/date';
import { SLOT_META } from '../_lib/constants';
import { slotRangeLabel } from '../_lib/slotLabel';

interface SearchHit {
  id: string;
  jobDate: string;
  timeSlot: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobScope: string | null;
  status: string | null;
  jobPic: string | null;
}

interface Props {
  query: string;
  /** Date the planner currently shows — those hits are already visible in the
   *  slot panels below, so they're de-emphasised here. */
  currentDate: string;
  /** Navigate the planner to the hit's date and expand/highlight the job —
   *  breakdown-lane hits land on the red Breakdown Jobs panel instead of a
   *  slot table, so the full hit is passed for the caller to route. */
  onGo: (hit: SearchHit) => void;
}

/**
 * Cross-day search results — the planner GET is date-scoped, so this band
 * surfaces matches from EVERY date under the search bar. Clicking a row
 * jumps the planner to that date and expands the job.
 */
export default function GlobalSearchResults({ query, currentDate, onGo }: Props) {
  const q = query.trim();
  const { data, isLoading } = useQuery<{ success: boolean; data: SearchHit[] }>({
    queryKey: ['detailing-search', q],
    enabled: q.length >= 2,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await fetch(`/api/detailing/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error('Search failed');
      return res.json();
    },
  });

  if (q.length < 2) return null;
  const hits = data?.data ?? [];
  const otherDays = hits.filter((h) => h.jobDate !== currentDate);

  return (
    <div className="border-b border-[var(--color-warm-border)] bg-surface-raised">
      <div className="flat-toolbar flex items-center justify-between">
        <p className="text-sm font-medium text-ink">
          All days · “{q}”
        </p>
        <span className="text-xs tabular-nums text-neutral-500">
          {hits.length}{hits.length === 50 ? '+' : ''}
        </span>
      </div>
      {isLoading ? (
        <p className="flat-section text-sm text-neutral-500" role="status">Searching…</p>
      ) : hits.length === 0 ? (
        <EmptyState compact bare title="No jobs match on any date" />
      ) : (
        <ul className="flat-rows max-h-72 overflow-y-auto overscroll-contain">
          {hits.map((h) => {
            const slotLabel = slotRangeLabel(SLOT_META.find((m) => m.key === h.timeSlot)?.label ?? h.timeSlot ?? '—');
            const isCurrent = h.jobDate === currentDate;
            return (
              <li key={h.id}>
                <button
                  type="button"
                  onClick={() => onGo(h)}
                  // polish-allow:disabled-fade The result is already on the current board.
                  className={`interactive flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-[var(--color-muted-bg)] sm:px-4 ${isCurrent ? 'opacity-60' : ''}`}
                  title={isCurrent ? 'On the board below' : `Open ${fmtDate(h.jobDate)}`}
                >
                  <span className="w-24 shrink-0 whitespace-nowrap text-xs font-medium tabular-nums text-ink">{fmtDate(h.jobDate)}</span>
                  <span className="w-24 shrink-0 truncate tabular-nums text-xs text-neutral-500" title={slotLabel}>{slotLabel}</span>
                  <span className="min-w-[7.5rem] shrink-0 whitespace-nowrap text-sm font-medium tabular-nums text-ink">{h.vehicleNumber || '—'}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-neutral-600" title={[h.company, h.jobScope].filter(Boolean).join(' · ') || undefined}>
                    {[h.company, h.jobScope].filter(Boolean).join(' · ') || '—'}
                  </span>
                  {isCurrent && (
                    <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500">This board</span>
                  )}
                  <StatusBadge status={h.status ?? 'PENDING'} size="sm" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {otherDays.length > 0 && (
        <p className="border-t border-[var(--color-warm-border)] px-3 py-1.5 text-xs text-neutral-400 sm:px-4">
          Click a row to jump to that day’s board.
        </p>
      )}
    </div>
  );
}
