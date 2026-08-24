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

type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'muted';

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
};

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

  const sectionChip = (key: string, label: string, tone: ChipTone): Chip => ({
    label,
    value: bySection[key] ?? 0,
    tone,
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

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {chips.map((chip) => {
        // StatCard visual language: eyebrow caption + tabular value, left-aligned.
        const body = (
          <dl className="contents">
            <dt className="crm-caption truncate" title={chip.label}>
              {chip.label}
            </dt>
            <dd
              className={`mt-2 text-3xl font-bold leading-none tracking-tight tabular-nums ${
                loading ? 'text-neutral-300' : TONE_VALUE_CLASS[chip.tone]
              }`}
            >
              {loading ? '—' : chip.value.toLocaleString()}
            </dd>
          </dl>
        );
        if (!chip.onClick || loading) {
          return (
            <div key={chip.label} className="card min-w-0 p-4 text-left">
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
            className={`card interactive min-w-0 p-4 text-left ${chip.active ? 'ring-2 ring-[var(--color-primary)]' : ''}`}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}
