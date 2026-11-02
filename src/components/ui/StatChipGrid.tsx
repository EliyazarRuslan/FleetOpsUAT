'use client';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'muted';

export interface StatChip {
  label: string;
  value: number;
  tone: ChipTone;
  /** When set (and not loading) the chip renders as a filter button. */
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

/** StatCard visual language: eyebrow caption + tabular value, left-aligned. */
function StatChipCard({ chip, loading }: { chip: StatChip; loading: boolean }) {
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
      <div data-tone={chip.tone} className="card signature-stat min-w-0 p-4 text-left">
        {body}
      </div>
    );
  }
  return (
    <button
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
}

/**
 * KPI chip strip shared by the register-style modules (accidents, availability).
 * Chips with an `onClick` act as section filters; the active one is ringed.
 */
export default function StatChipGrid({ chips, loading }: { chips: StatChip[]; loading: boolean }) {
  return (
    <div className="signature-stats grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {chips.map((chip) => (
        <StatChipCard key={chip.label} chip={chip} loading={loading} />
      ))}
    </div>
  );
}
