'use client';

import { useState } from 'react';

interface PickupByCellProps {
  value: string;
  runners: string[];
  jobId: string;
  onSave: (id: string, key: string, val: string) => void;
}

export default function PickupByCell({ value, runners, jobId, onSave }: PickupByCellProps) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  const options = Array.from(new Set([...runners, value].filter(Boolean)));

  if (!editing) {
    return (
      // react-doctor-disable-next-line react-doctor/no-gray-on-colored-background -- neutral-600 is default state; on hover text shifts to amber-900 paired with bg-amber-50
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setEditing(true); }}
        className="interactive inline-block min-w-[1.5rem] -mx-1 rounded px-1 text-left text-xs text-neutral-600 hover:text-amber-900 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200"
        title="Click to set Pick Up By"
      >
        {value || <span className="text-neutral-300">-</span>}
      </button>
    );
  }

  return (
    <select
      ref={(el) => { el?.focus(); }}
      aria-label="Pick up person"
      value={value}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const next = e.target.value;
        if (next !== value) onSave(jobId, 'pickUpBy', next);
        setEditing(false);
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
      className="h-9 sm:h-7 rounded-md border border-amber-300 bg-amber-50 px-1.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    >
      <option value="">(unassigned)</option>
      {options.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
}
