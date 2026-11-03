'use client';

import SlotCapacityControl from '../SlotCapacityControl';

interface SlotPanelHeaderProps {
  slotKey: string;
  label: string;
  count: number;
  maxSlots?: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  allColumns: boolean;
  /** Absent = a saved view decides the columns (no toggle). */
  onToggleColumns?: () => void;
  headerAction?: React.ReactNode;
}

/** Light, collapsible slot header: label, extra action, column toggle, capacity. */
export default function SlotPanelHeader({ slotKey, label, count, maxSlots, collapsed, onToggleCollapse, allColumns, onToggleColumns, headerAction }: SlotPanelHeaderProps) {
  return (
    <div className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 ${collapsed ? '' : 'border-b border-[var(--color-warm-border)]'}`}>
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-controls={`slot-panel-${slotKey}`}
        className="interactive flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <svg className={`size-4 shrink-0 text-neutral-500 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
        </svg>
        <h2 className="section-title whitespace-nowrap">{label}</h2>
      </button>
      <div className="flex flex-wrap items-center gap-2">
        {headerAction}
        {onToggleColumns && <button
          type="button"
          aria-label={`Show ${allColumns ? 'essential' : 'all'} columns for ${label}`}
          aria-pressed={allColumns}
          onClick={onToggleColumns}
          className="interactive hidden h-8 shrink-0 items-center rounded-md border border-neutral-200 bg-surface-raised px-3 text-xs font-medium text-neutral-600 hover:border-neutral-300 hover:text-ink md:inline-flex"
        >
          {allColumns ? 'Essential columns' : 'All columns'}
        </button>}
        <SlotCapacityControl slotKey={slotKey} slotLabel={label} count={count} max={maxSlots} />
      </div>
    </div>
  );
}
