'use client';

import CapacityBar from '../CapacityBar';

interface KanbanColumnHeadProps {
  label: string;
  count: number;
  maxSlots?: number;
  collapsed: boolean;
  onToggle: () => void;
}

/** Light column head: label, booked/capacity, count, thin divider. */
export default function KanbanColumnHead({ label, count, maxSlots, collapsed, onToggle }: KanbanColumnHeadProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className="interactive dashboard-touch flex items-center justify-between gap-2 border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-2 text-left"
    >
      <span className="flex min-w-0 items-center gap-2">
        <svg className={`size-3.5 shrink-0 text-neutral-500 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
        </svg>
        <h3 className="truncate text-sm font-semibold text-ink" title={label}>{label}</h3>
      </span>
      {/* Same readout as the table's slot header — booked/capacity. */}
      <span className="shrink-0"><CapacityBar count={count} max={maxSlots} /></span>
    </button>
  );
}
