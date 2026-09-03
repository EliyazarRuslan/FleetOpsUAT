'use client';

import StatChipGrid, { type ChipTone, type StatChip } from '@/components/ui/StatChipGrid';
import type { AccidentRegister } from '@/lib/accidentCases';
import type { AccidentStats } from './types';

interface AccidentStatsStripProps {
  stats?: AccidentStats;
  loading: boolean;
  register: AccidentRegister;
  section: string;
  onSectionChip: (section: string) => void;
  onClearFilters: () => void;
}

/**
 * KPI chips per register. Backlog leads with the numbers ops watch daily
 * (overdue repairs, cases physically in workshop, repairs waiting to be
 * billed); Repair Done tracks the closure pipeline. Section chips filter.
 */
export default function AccidentStatsStrip({
  stats,
  loading,
  register,
  section,
  onSectionChip,
  onClearFilters,
}: AccidentStatsStripProps) {
  const bySection = stats?.bySection ?? {};
  const total = stats?.total ?? 0;

  const sectionChip = (key: string, label: string, tone: ChipTone): StatChip => ({
    label,
    value: bySection[key] ?? 0,
    tone,
    onClick: bySection[key] ? () => onSectionChip(key) : undefined,
    active: section === key,
  });

  let chips: StatChip[];
  if (register === 'BACKLOG') {
    const pendingArrange =
      (bySection['AETOS (PENDING FOR ARRANGEMENT)'] ?? 0) +
      (bySection['CERTIS (PENDING FOR ARRANGEMENT)'] ?? 0) +
      (bySection['PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771'] ?? 0);
    chips = [
      { label: 'Total Cases', value: total, tone: 'neutral', onClick: onClearFilters },
      { label: 'Overdue', value: stats?.overdue ?? 0, tone: 'danger' },
      { label: 'In Workshop', value: stats?.inWorkshop ?? 0, tone: 'violet' },
      sectionChip('Active Backlog', 'Active Backlog', 'info'),
      { label: 'Pending Arrange', value: pendingArrange, tone: 'warning' },
      sectionChip('REPAIR DONE PENDING FOR BILLING', 'To Bill', 'success'),
    ];
  } else {
    chips = [
      { label: 'Total Cases', value: total, tone: 'neutral', onClick: onClearFilters },
      sectionChip('Repair Completed', 'Repair Completed', 'success'),
      sectionChip('WindScreen Claim', 'Windscreen', 'info'),
      sectionChip('Claiming TP', 'Claiming TP', 'warning'),
      sectionChip('Case done and To Close MX', 'To Close MX', 'violet'),
      sectionChip('Case done and MX Closed', 'MX Closed', 'muted'),
    ];
  }

  return <StatChipGrid chips={chips} loading={loading} />;
}
