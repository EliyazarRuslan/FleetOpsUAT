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

type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'muted' | 'primary';

interface Chip {
  label: string;
  value: number;
  tone: ChipTone;
  onClick?: () => void;
  active?: boolean;
}

// Value color routed through the §9 status tokens — never raw palette classes.
const TONE_VALUE_CLASS: Record<ChipTone, string> = {
  neutral: 'text-charcoal',
  success: 'text-[var(--status-success-fg)]',
  warning: 'text-[var(--status-warning-fg)]',
  danger: 'text-[var(--status-danger-fg)]',
  info: 'text-[var(--status-info-fg)]',
  violet: 'text-[var(--status-violet-fg)]',
  muted: 'text-neutral-500',
  primary: 'text-[var(--color-primary-accessible)]',
};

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

  const statusChip = (label: string, normalized: string, tone: ChipTone): Chip => {
    const rawKey = findRawKey(byStatus, normalized);
    return {
      label,
      value: rawKey ? byStatus[rawKey] : 0,
      tone,
      onClick: rawKey ? () => onStatusChip(rawKey) : undefined,
      active: rawKey != null && status === rawKey,
    };
  };

  let chips: Chip[];
  if (tab === 'available') {
    const available = statusChip('Available', 'available', 'success');
    const workshop = statusChip('Workshop', 'workshop', 'violet');
    const reserved = sumWhere(byStatus, (k) => k.startsWith('reserved') && k !== 'reserved for disposal');
    const disposal = sumWhere(byStatus, (k) => DISPOSAL_KEYS.has(k));
    const other = Math.max(0, total - available.value - workshop.value - reserved - disposal);
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      available,
      workshop,
      { label: 'Reserved', value: reserved, tone: 'warning' },
      { label: 'Disposal', value: disposal, tone: 'danger' },
      { label: 'Other', value: other, tone: 'info' },
    ];
  } else if (tab === 'close-rental') {
    const pending = statusChip('Pending Close', 'pending close rental', 'warning');
    const workshop = statusChip('Workshop', 'workshop', 'violet');
    const qc = statusChip('Pending QC', 'pending qc', 'info');
    const other = Math.max(0, total - pending.value - workshop.value - qc.value);
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      pending,
      workshop,
      qc,
      { label: 'Other', value: other, tone: 'muted' },
    ];
  } else if (tab === 'loust') {
    chips = [
      { label: 'Total', value: total, tone: 'primary', onClick: onClearFilters },
      ...Object.keys(byCategory)
        .sort()
        .map((pool): Chip => ({
          label: pool,
          value: byCategory[pool],
          tone: 'neutral',
          onClick: () => onCategoryChip(pool),
          active: category === pool,
        })),
    ];
  } else {
    const onHire = findRawKey(byStatus, 'lt');
    chips = [
      { label: 'Total', value: total, tone: 'neutral' },
      { label: 'On Hire', value: onHire ? byStatus[onHire] : 0, tone: 'success' },
      { label: 'Ending ≤ 90d', value: endingSoon ?? 0, tone: 'danger' },
    ];
  }

  return (
    <div className="signature-stats grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {chips.map((chip) => {
        // StatCard visual language: eyebrow caption + tabular value, left-aligned.
        const body = (
          <dl className="contents">
            <dt className="signature-label crm-caption truncate" title={chip.label}>
              {chip.label}
            </dt>
            <dd
              className={`signature-value mt-2 text-3xl font-bold leading-none tracking-tight tabular-nums ${
                loading ? 'text-neutral-300' : TONE_VALUE_CLASS[chip.tone]
              }`}
            >
              {loading ? '—' : chip.value.toLocaleString()}
            </dd>
          </dl>
        );
        if (!chip.onClick || loading) {
          return (
            <div key={chip.label} data-tone={chip.tone} className="card signature-stat min-w-0 p-4 text-left">
              {body}
            </div>
          );
        }
        return (
          <button
            key={chip.label}
            type="button"
            onClick={chip.onClick}
            data-tone={chip.tone}
      aria-pressed={chip.active ?? false}
            title={chip.active ? 'Click to clear this filter' : `Filter by ${chip.label}`}
            className={`card signature-stat interactive min-w-0 p-4 text-left ${chip.active ? 'ring-2 ring-[var(--color-primary)]' : ''}`}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}
