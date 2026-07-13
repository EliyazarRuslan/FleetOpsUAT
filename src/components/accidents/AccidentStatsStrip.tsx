'use client';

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

interface Chip {
  label: string;
  value: number;
  color: string;
  onClick?: () => void;
  active?: boolean;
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

  const sectionChip = (key: string, label: string, color: string): Chip => ({
    label,
    value: bySection[key] ?? 0,
    color,
    onClick: bySection[key] ? () => onSectionChip(key) : undefined,
    active: section === key,
  });

  let chips: Chip[];
  if (register === 'BACKLOG') {
    const pendingArrange =
      (bySection['AETOS (PENDING FOR ARRANGEMENT)'] ?? 0) +
      (bySection['CERTIS (PENDING FOR ARRANGEMENT)'] ?? 0) +
      (bySection['PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771'] ?? 0);
    chips = [
      { label: 'Total Cases', value: total, color: 'text-charcoal', onClick: onClearFilters },
      { label: 'Overdue', value: stats?.overdue ?? 0, color: 'text-red-600' },
      { label: 'In Workshop', value: stats?.inWorkshop ?? 0, color: 'text-violet-600' },
      sectionChip('Active Backlog', 'Active Backlog', 'text-blue-600'),
      { label: 'Pending Arrange', value: pendingArrange, color: 'text-amber-600' },
      sectionChip('REPAIR DONE PENDING FOR BILLING', 'To Bill', 'text-emerald-600'),
    ];
  } else {
    chips = [
      { label: 'Total Cases', value: total, color: 'text-charcoal', onClick: onClearFilters },
      sectionChip('Repair Completed', 'Repair Completed', 'text-emerald-600'),
      sectionChip('WindScreen Claim', 'Windscreen', 'text-blue-600'),
      sectionChip('Claiming TP', 'Claiming TP', 'text-amber-600'),
      sectionChip('Case done and To Close MX', 'To Close MX', 'text-violet-600'),
      sectionChip('Case done and MX Closed', 'MX Closed', 'text-neutral-500'),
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
