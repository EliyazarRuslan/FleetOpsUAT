'use client';

import SlotCapacityControl from '../SlotCapacityControl';

interface EmptySlotLineProps {
  slotKey: string;
  label: string;
  maxSlots?: number;
  /** Booked today (done jobs still hold their place); 0 when truly empty. */
  booked?: number;
  onAdd: () => void;
  headerAction?: React.ReactNode;
}

/** An empty slot collapses to one line: "0930–1000 · 0/15 · + Add". */
export default function EmptySlotLine({ slotKey, label, maxSlots, booked = 0, onAdd, headerAction }: EmptySlotLineProps) {
  return (
    <div className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm">
      <h2 className="section-title whitespace-nowrap">{label}</h2>
      <span aria-hidden="true" className="text-neutral-300">·</span>
      <SlotCapacityControl slotKey={slotKey} slotLabel={label} count={booked} max={maxSlots} />
      <span aria-hidden="true" className="text-neutral-300">·</span>
      <span className="text-neutral-500">{booked > 0 ? 'No open jobs' : 'No jobs'}</span>
      <button
        type="button"
        onClick={onAdd}
        aria-label={`Add a job to ${label}`}
        className="interactive rounded-md px-1.5 py-0.5 font-medium text-charcoal hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        + Add
      </button>
      {headerAction && <div className="ml-auto">{headerAction}</div>}
    </div>
  );
}
