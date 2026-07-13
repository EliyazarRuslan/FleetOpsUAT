'use client';

import { normalizeStatusKey } from './helpers';
import type { AvailabilityStats, TabKey } from './types';

interface AvailabilityStatsStripProps {
  stats?: AvailabilityStats;
  loading: boolean;
  tab: TabKey;
  status: string;
  category: string;
  onStatusChip: (rawStatus: string) => void;
  onCategoryChip: (rawCategory: string) => void;
  onClearFilters: () => void;
  /** Long Term only: rows with contract end past-due or within 90 days. */
  endingSoon?: number;
}

interface Chip {
  label: string;
  value: number;
  color: string;
  onClick?: () => void;
  active?: boolean;
}

const DISPOSAL_KEYS = new Set(['confirmed to dispose', 'reserved for disposal', 'pending dealer collection']);

function findRawKey(record: Record<string, number>, normalized: string): string | null {
  return Object.keys(record).find((k) => normalizeStatusKey(k) === normalized) ?? null;
}

function sumWhere(record: Record<string, number>, predicate: (normalizedKey: string) => boolean): number {
  return Object.entries(record).reduce((acc, [k, v]) => (predicate(normalizeStatusKey(k)) ? acc + v : acc), 0);
}

export default function AvailabilityStatsStrip({
  stats,
  loading,
  tab,
  status,
  category,
  onStatusChip,
  onCategoryChip,
  onClearFilters,
  endingSoon,
}: AvailabilityStatsStripProps) {
  const byStatus = stats?.byStatus ?? {};
  const byCategory = stats?.byCategory ?? {};
  const total = stats?.total ?? 0;

  const statusChip = (label: string, normalized: string, color: string): Chip => {
    const rawKey = findRawKey(byStatus, normalized);
    return {
      label,
      value: rawKey ? byStatus[rawKey] : 0,
      color,
      onClick: rawKey ? () => onStatusChip(rawKey) : undefined,
      active: rawKey != null && status === rawKey,
    };
  };

  let chips: Chip[];
  if (tab === 'available') {
    const available = statusChip('Available', 'available', 'text-emerald-600');
    const workshop = statusChip('Workshop', 'workshop', 'text-violet-600');
    const reserved = sumWhere(byStatus, (k) => k.startsWith('reserved') && k !== 'reserved for disposal');
    const disposal = sumWhere(byStatus, (k) => DISPOSAL_KEYS.has(k));
    const other = Math.max(0, total - available.value - workshop.value - reserved - disposal);
    chips = [
      { label: 'Total', value: total, color: 'text-charcoal', onClick: onClearFilters },
      available,
      workshop,
      { label: 'Reserved', value: reserved, color: 'text-amber-600' },
      { label: 'Disposal', value: disposal, color: 'text-red-600' },
      { label: 'Other', value: other, color: 'text-blue-600' },
    ];
  } else if (tab === 'close-rental') {
    const pending = statusChip('Pending Close', 'pending close rental', 'text-amber-600');
    const workshop = statusChip('Workshop', 'workshop', 'text-violet-600');
    const qc = statusChip('Pending QC', 'pending qc', 'text-blue-600');
    const other = Math.max(0, total - pending.value - workshop.value - qc.value);
    chips = [
      { label: 'Total', value: total, color: 'text-charcoal', onClick: onClearFilters },
      pending,
      workshop,
      qc,
      { label: 'Other', value: other, color: 'text-neutral-500' },
    ];
  } else if (tab === 'loust') {
    chips = [
      { label: 'Total', value: total, color: 'text-[var(--color-primary-accessible)]', onClick: onClearFilters },
      ...Object.keys(byCategory)
        .sort()
        .map((pool) => ({
          label: pool,
          value: byCategory[pool],
          color: 'text-charcoal',
          onClick: () => onCategoryChip(pool),
          active: category === pool,
        })),
    ];
  } else {
    const onHire = findRawKey(byStatus, 'lt');
    chips = [
      { label: 'Total', value: total, color: 'text-charcoal' },
      { label: 'On Hire', value: onHire ? byStatus[onHire] : 0, color: 'text-emerald-600' },
      { label: 'Ending ≤ 90d', value: endingSoon ?? 0, color: 'text-red-600' },
    ];
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {chips.map((chip) => {
        const body = (
          <>
            <p className="label-section truncate text-neutral-400">{chip.label}</p>
            <p className={`text-2xl font-bold ${loading ? 'text-neutral-300' : chip.color}`}>
              {loading ? '—' : chip.value.toLocaleString()}
            </p>
          </>
        );
        if (!chip.onClick || loading) {
          return (
            <div key={chip.label} className="card min-w-0 p-3 text-center">
              {body}
            </div>
          );
        }
        return (
          <button
            key={chip.label}
            type="button"
            onClick={chip.onClick}
            aria-pressed={chip.active ?? false}
            title={chip.active ? 'Click to clear this filter' : `Filter by ${chip.label}`}
            className={`card interactive min-w-0 p-3 text-center ${chip.active ? 'ring-2 ring-[var(--color-primary)]' : ''}`}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}
