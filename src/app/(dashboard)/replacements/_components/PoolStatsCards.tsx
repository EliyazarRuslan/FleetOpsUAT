'use client';

import type { Stats } from './poolTypes';

interface PoolStatsCardsProps {
  stats: Stats;
  statsLoading: boolean;
  statusFilter: string;
  onFilter: (status: string) => void;
}

/**
 * Stats — clickable: sets the status filter (Total clears it; clicking the
 * active card clears it again). Statuses mirror the API stats CASE mapping in
 * /api/fleet/replacements.
 */
export default function PoolStatsCards({ stats, statsLoading, statusFilter, onFilter }: PoolStatsCardsProps) {
  return (
    <div className="signature-stats grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
      {[
        { label: 'Total', value: stats.total, color: 'text-charcoal', status: '' },
        { label: 'Available', value: stats.available, color: 'text-emerald-600', status: 'Available' },
        { label: 'Replacement Out', value: stats.replacementOut, color: 'text-amber-600', status: 'Replacement' },
        { label: 'Workshop', value: stats.workshop, color: 'text-violet-600', status: 'Workshop' },
        { label: 'Reserved', value: stats.reserved, color: 'text-blue-600', status: 'Reserved For Replacement' },
        { label: 'Short Term', value: stats.shortTerm, color: 'text-orange-600', status: 'Short Term' },
      ].map((st) => {
        const active = st.status !== '' && statusFilter === st.status;
        return (
          <button
            key={st.label}
            type="button"
            onClick={() => onFilter(active ? '' : st.status)}
            aria-pressed={active}
            title={st.status ? `Filter by ${st.status}` : 'Show all statuses'}
            className={`card signature-stat signature-metric-stack interactive flex min-h-11 min-w-0 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-shadow hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] ${active ? 'ring-2 ring-[var(--color-primary)]' : ''}`}
          >
            <span className="signature-label text-xs text-neutral-600">{st.label}</span>
            <span className={`signature-value shrink-0 text-lg font-semibold tabular-nums ${statsLoading ? 'text-neutral-300' : st.value === 0 ? 'text-neutral-500' : st.color}`}>{statsLoading ? '—' : st.value}</span>
          </button>
        );
      })}
    </div>
  );
}
