'use client';

import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtIsoDate } from '@/lib/sgTime';
import { SLOT_META, STATUS_LABEL, STATUS_TONE } from '../_lib/constants';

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

// jobDate is a plain 'yyyy-MM-dd' date, not an instant — fmtIsoDate renders it
// UTC-pinned so it can never drift a day off (see src/lib/sgTime.ts).
const fmtDate = fmtIsoDate;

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
    <div className="rounded-xl border border-neutral-200 bg-white">
      <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-2">
        <p className="text-xs font-semibold uppercase tracking-label text-neutral-500">
          All days · “{q}”
        </p>
        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-bold tabular-nums text-neutral-600">
          {hits.length}{hits.length === 50 ? '+' : ''}
        </span>
      </div>
      {isLoading ? (
        <p className="px-4 py-3 text-xs text-neutral-400">Searching…</p>
      ) : hits.length === 0 ? (
        <p className="px-4 py-3 text-xs italic text-neutral-400">No jobs match on any date.</p>
      ) : (
        <ul className="max-h-72 divide-y divide-neutral-100 overflow-y-auto overscroll-contain">
          {hits.map((h) => {
            const slotLabel = SLOT_META.find((m) => m.key === h.timeSlot)?.label ?? h.timeSlot ?? '—';
            const isCurrent = h.jobDate === currentDate;
            return (
              <li key={h.id}>
                <button
                  type="button"
                  onClick={() => onGo(h)}
                  className={`interactive flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-neutral-50 ${isCurrent ? 'opacity-60' : ''}`}
                  title={isCurrent ? 'On the board below' : `Open ${fmtDate(h.jobDate)}`}
                >
                  <span className="w-24 shrink-0 text-xs font-semibold tabular-nums text-charcoal">{fmtDate(h.jobDate)}</span>
                  <span className="w-24 shrink-0 truncate font-mono text-[11px] text-neutral-500">{slotLabel}</span>
                  <span className="w-28 shrink-0 truncate text-sm font-semibold text-charcoal">{h.vehicleNumber || '—'}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-neutral-600">
                    {[h.company, h.jobScope].filter(Boolean).join(' · ') || '—'}
                  </span>
                  {isCurrent && (
                    <span className="shrink-0 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label text-neutral-500">
                      This board
                    </span>
                  )}
                  <StatusBadge tone={STATUS_TONE[h.status ?? ''] ?? 'neutral'} size="sm">
                    {STATUS_LABEL[h.status ?? ''] ?? (h.status ?? 'Pending').replace(/_/g, ' ')}
                  </StatusBadge>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {otherDays.length > 0 && (
        <p className="border-t border-neutral-100 px-4 py-1.5 text-[11px] text-neutral-400">
          Click a row to jump to that day’s board.
        </p>
      )}
    </div>
  );
}
