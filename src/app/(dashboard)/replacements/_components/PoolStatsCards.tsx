'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import type { Stats } from './poolTypes';

interface PoolStatsCardsProps {
  stats: Stats;
  statsLoading: boolean;
  statusFilter: string;
  onFilter: (status: string) => void;
}

/** Card label · stats field · status it filters to ('' = all). Mirrors the API stats CASE mapping in /api/fleet/replacements. */
const POOL_STAT_CARDS: { label: string; key: keyof Stats; status: string }[] = [
  { label: 'Total', key: 'total', status: '' },
  { label: 'Available', key: 'available', status: 'Available' },
  { label: 'Replacement out', key: 'replacementOut', status: 'Replacement' },
  { label: 'Workshop', key: 'workshop', status: 'Workshop' },
  { label: 'Reserved', key: 'reserved', status: 'Reserved For Replacement' },
  { label: 'Short term', key: 'shortTerm', status: 'Short Term' },
];

/**
 * Pool KPIs — clickable: sets the status filter (Total clears it; clicking the
 * active card clears it again). Values stay neutral; the status pill in each
 * row carries the colour.
 */
export default function PoolStatsCards({ stats, statsLoading, statusFilter, onFilter }: PoolStatsCardsProps) {
  const items = POOL_STAT_CARDS.map((card) => {
    const active = card.status !== '' && statusFilter === card.status;
    return {
      label: card.label,
      value: stats[card.key],
      selected: active,
      onClick: () => onFilter(active ? '' : card.status),
    };
  });
  return <StatStrip items={items} loading={statsLoading} />;
}
