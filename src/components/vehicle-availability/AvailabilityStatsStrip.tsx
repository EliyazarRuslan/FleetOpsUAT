'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import { statusKey } from './statusVocabulary';
import type { AvailabilityStats, TabKey } from './types';

interface AvailabilityStatsStripProps {
  stats?: AvailabilityStats;
  loading: boolean;
  tab: TabKey;
  /** Active status filter key (statusKey). */
  status: string;
  category: string;
  onStatusChip: (statusKey: string) => void;
  onCategoryChip: (rawCategory: string) => void;
  onClearFilters: () => void;
  /** Long Term only: rows with contract end past-due or within 90 days. */
  endingSoon?: number;
}

/** Values stay neutral; only the disposal and contract-ending counts are alerts. */
type ChipTone = 'neutral' | 'danger';

interface Chip {
  label: string;
  value: number;
  tone: ChipTone;
  onClick?: () => void;
  active?: boolean;
}


const DISPOSAL_KEYS = new Set(['confirmed to dispose', 'reserved for disposal', 'pending dealer collection']);

/** Count for one status key — every stored spelling summed ("LT" + "Long Term"). */
function countFor(record: Record<string, number>, key: string): number {
  return sumWhere(record, (k) => k === key);
}

function sumWhere(record: Record<string, number>, predicate: (key: string) => boolean): number {
  return Object.entries(record).reduce((acc, [k, v]) => (predicate(statusKey(k)) ? acc + v : acc), 0);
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

  const statusChip = (label: string, key: string): Chip => {
    const value = countFor(byStatus, key);
    return {
      label,
      value,
      tone: 'neutral',
      onClick: value > 0 ? () => onStatusChip(key) : undefined,
      active: status === key,
    };
  };

  let chips: Chip[];
  if (tab === 'available') {
    const available = statusChip('Available', 'available');
    const workshop = statusChip('Workshop', 'workshop');
    const reserved = sumWhere(byStatus, (k) => k.startsWith('reserved') && k !== 'reserved for disposal');
    const disposal = sumWhere(byStatus, (k) => DISPOSAL_KEYS.has(k));
    const other = Math.max(0, total - available.value - workshop.value - reserved - disposal);
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      available,
      workshop,
      { label: 'Reserved', value: reserved, tone: 'neutral' },
      { label: 'Disposal', value: disposal, tone: 'danger' },
      { label: 'Other', value: other, tone: 'neutral' },
    ];
  } else if (tab === 'close-rental') {
    const pending = statusChip('Pending close', 'pending close rental');
    const workshop = statusChip('Workshop', 'workshop');
    const qc = statusChip('Pending QC', 'pending qc');
    const other = Math.max(0, total - pending.value - workshop.value - qc.value);
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      pending,
      workshop,
      qc,
      { label: 'Other', value: other, tone: 'neutral' },
    ];
  } else if (tab === 'loust') {
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      ...Object.keys(byCategory)
        .sort()
        .map((pool): Chip => ({
          // Category chips say so, so "ShortTerm Pool" never reads as a status.
          label: `Category · ${pool}`,
          value: byCategory[pool],
          tone: 'neutral',
          onClick: () => onCategoryChip(pool),
          active: category === pool,
        })),
    ];
  } else {
    chips = [
      { label: 'Total', value: total, tone: 'neutral', onClick: onClearFilters },
      { ...statusChip('Long term', 'long term'), label: 'On hire (long term)' },
      { label: 'Ending within 90 days', value: endingSoon ?? 0, tone: 'danger' },
    ];
  }

  return (
    <StatStrip
      loading={loading}
      items={chips.map((chip) => ({
        label: chip.label,
        value: chip.value,
        tone: chip.tone,
        onClick: chip.onClick,
        selected: chip.active,
      }))}
    />
  );
}
