'use client';

import { useState } from 'react';
import { SLOT_META } from '../../_lib/constants';

interface RescheduleControlProps {
  jobId: string;
  /** Plate, already normalised through `s()` — aria label only. */
  vehicleNumber: string;
  date: string;
  /** Slot key the job currently sits in (drives the reschedule select). */
  slotKey: string;
  handleSave: (id: string, key: string, value: string) => void;
}

/**
 * Reschedule: pick date + slot, then press Reschedule to move. Date/slot picks
 * stage locally and only move the job when the CCE presses Reschedule (an
 * onChange move was too easy to fire by accident). Seeded from props; the row
 * remounts per expansion.
 */
export default function RescheduleControl({ jobId, vehicleNumber, date, slotKey, handleSave }: RescheduleControlProps) {
  const [draftDate, setDraftDate] = useState(date); // react-doctor-disable-line react-doctor/no-derived-useState -- deliberate draft; applied only via the Reschedule button
  const [draftSlot, setDraftSlot] = useState(slotKey); // react-doctor-disable-line react-doctor/no-derived-useState -- deliberate draft; applied only via the Reschedule button
  const rescheduleDirty = (draftDate !== date && draftDate !== '') || draftSlot !== slotKey;
  const applyReschedule = () => {
    if (draftDate && draftDate !== date) handleSave(jobId, 'jobDate', draftDate);
    if (draftSlot !== slotKey) handleSave(jobId, 'timeSlot', draftSlot);
  };
  return (
    <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1">
      <svg className="size-3.5 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
      <input
        type="date"
        aria-label="Move to another date"
        value={draftDate}
        onChange={(e) => setDraftDate(e.target.value)}
        className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded w-28"
        title="Pick a date, then press Reschedule"
      />
      <select
        aria-label="Move to another time slot"
        value={draftSlot}
        onChange={(e) => setDraftSlot(e.target.value)}
        className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded"
        title="Pick a slot, then press Reschedule"
      >
        {/* A lane outside SLOT_META (legacy or blank time_slot) still
            needs an option, else the select misreports where the job is. */}
        {!SLOT_META.some((m) => m.key === draftSlot) && (
          <option value={draftSlot}>{draftSlot || 'Unassigned'}</option>
        )}
        {SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <button
        type="button"
        onClick={applyReschedule}
        disabled={!rescheduleDirty}
        className="interactive ml-1 inline-flex h-6 items-center rounded-md bg-charcoal px-2 text-3xs font-extrabold uppercase tracking-label text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40"
        title={rescheduleDirty ? 'Move this job to the picked date and slot' : 'Pick a different date or slot first'}
        aria-label={`Reschedule job ${vehicleNumber || ''} to the picked date and slot`}
      >
        Reschedule
      </button>
    </div>
  );
}
