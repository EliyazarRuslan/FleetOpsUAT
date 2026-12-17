'use client';

import SlotCapacityControl from '../SlotCapacityControl';
import { slotTileFoot } from '../../_lib/plannerDisplay';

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
  /** Opens Add job preset to this slot; absent = no "Add to slot" button. */
  onAdd?: () => void;
}

/** "Full" (warning) or "2 over" (danger) beside the booked bar; nothing while there is room. */
export function CapacityChip({ count, max }: { count: number; max?: number }) {
  const foot = slotTileFoot(count, max);
  if (!foot || foot.tone === 'neutral') return null;
  return <span className="cc-pill" data-tone={foot.tone}>{foot.text}</span>;
}

export function PanelChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span aria-hidden="true" className="cc-chevron">
      <svg className={`size-3.5 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
      </svg>
    </span>
  );
}

/** Collapsible slot header: chevron + title, booked bar, Full chip, then the panel actions. */
export default function SlotPanelHeader({ slotKey, label, count, maxSlots, collapsed, onToggleCollapse, allColumns, onToggleColumns, headerAction, onAdd }: SlotPanelHeaderProps) {
  return (
    <div className={`cc-panel-head cc-lane-head ${collapsed ? '' : 'border-b border-[var(--color-warm-border)]'}`}>
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-controls={`slot-panel-${slotKey}`}
        className="interactive dashboard-touch flex min-w-0 items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <PanelChevron collapsed={collapsed} />
        <h2 className="cc-panel-title">{label}</h2>
      </button>
      <SlotCapacityControl slotKey={slotKey} slotLabel={label} count={count} max={maxSlots} />
      <CapacityChip count={count} max={maxSlots} />
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {headerAction}
        {/* .cc-btn sets display, so the md+ gate sits on a wrapper. */}
        {onToggleColumns && <span className="hidden md:inline-flex">
          <button
            type="button"
            aria-label={`Show ${allColumns ? 'essential' : 'all'} columns for ${label}`}
            aria-pressed={allColumns}
            onClick={onToggleColumns}
            className="dashboard-touch cc-btn cc-btn-sm"
          >
            {allColumns ? 'Essential columns' : 'All columns'}
          </button>
        </span>}
        {/* Phones have the list's own "Add job" row, so this is md+ only. */}
        {onAdd && (
          <span className="hidden md:inline-flex">
            <button type="button" onClick={onAdd} aria-label={`Add a job to ${label}`} className="dashboard-touch cc-btn cc-btn-sm">
              Add to slot
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
