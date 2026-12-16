'use client';

import StatCard from '@/components/ui/StatCard';
import type { StatTone } from '@/components/ui/stat/statValue';

export interface StatTileProps {
  label: string;
  value: string | number;
  sub?: string;
  accent?: 'charcoal' | 'red' | 'amber' | 'green';
  href?: string;
}

const ACCENT_TONE: Record<NonNullable<StatTileProps['accent']>, StatTone> = {
  charcoal: 'neutral',
  red: 'danger',
  amber: 'warning',
  green: 'success',
};

/** Chart-module KPI tile — the shared StatCard, optionally wrapped in a link. */
export default function StatTile({ label, value, sub, accent = 'charcoal', href }: StatTileProps) {
  const card = <StatCard label={label} value={value} sub={sub} tone={ACCENT_TONE[accent]} />;
  if (!href) return card;
  return (
    <a href={href} className="dashboard-touch block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink [&>div]:hover:border-neutral-300">
      {card}
    </a>
  );
}
