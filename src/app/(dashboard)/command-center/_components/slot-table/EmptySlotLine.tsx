'use client';

import SlotCapacityControl from '../SlotCapacityControl';
import { CapacityChip } from './SlotPanelHeader';

interface EmptySlotLineProps {
  slotKey: string;
  label: string;
  maxSlots?: number;
  /** Booked today (done jobs still hold their place); 0 when truly empty. */
  booked?: number;
  onAdd: () => void;
  headerAction?: React.ReactNode;
}

/** An empty slot collapses to one header line: title · booked bar · "No jobs" · Add to slot. */
export default function EmptySlotLine({ slotKey, label, maxSlots, booked = 0, onAdd, headerAction }: EmptySlotLineProps) {
  return (
    <div className="cc-lane cc-panel-head cc-lane-empty">
      <h2 className="cc-panel-title">{label}</h2>
      <SlotCapacityControl slotKey={slotKey} slotLabel={label} count={booked} max={maxSlots} />
      <CapacityChip count={booked} max={maxSlots} />
      <span className="cc-caption">{booked > 0 ? 'No open jobs' : 'No jobs'}</span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {headerAction}
        <button type="button" onClick={onAdd} aria-label={`Add a job to ${label}`} className="dashboard-touch cc-btn cc-btn-sm">
          Add to slot
        </button>
      </div>
    </div>
  );
}
