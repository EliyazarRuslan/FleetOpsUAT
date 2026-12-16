'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useState } from 'react';
import Select from '@/components/ui/Select';
import { SLOT_META } from '../../_lib/constants';

/** Lanes a job can move to. The merged "Open / Close Rental" lane duplicates
 *  Open Rental + Close Rental, so it is offered only to a job already in it;
 *  a legacy or blank lane keeps its own option so the control never misreports. */
function rescheduleSlotOptions(current: string) {
  const lanes = SLOT_META.filter((m) => m.key !== 'RETURNS' || current === 'RETURNS')
    .map((m) => ({ value: m.key, label: m.label }));
  return SLOT_META.some((m) => m.key === current) ? lanes : [{ value: current, label: current || 'Unassigned' }, ...lanes];
}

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
    // flat-allow: date input control
    <div className="flex h-9 items-center gap-1.5 rounded-md border border-[var(--color-control-border)] bg-surface-raised pl-2.5 pr-1">
      <svg className="size-4 shrink-0 text-neutral-500" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
      <input
        type="date"
        aria-label="Move to another date"
        value={draftDate}
        onChange={(e) => setDraftDate(e.target.value)}
        className="h-7 w-32 rounded border-none bg-transparent text-sm tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        title="Pick a date, then press Reschedule"
      />
      <span aria-hidden="true" className="h-5 w-px bg-[var(--color-warm-border)]" />
      <Select
        aria-label="Move to another time slot"
        selectSize="compact"
        value={draftSlot}
        onChange={(e) => setDraftSlot(e.target.value)}
        options={rescheduleSlotOptions(slotKey)}
        className="min-w-36"
      />
      <button
        type="button"
        onClick={applyReschedule}
        disabled={!rescheduleDirty}
        className={`interactive touch-hit ml-1 inline-flex h-7 items-center rounded px-2.5 text-sm font-semibold bg-inverse text-on-inverse hover:bg-inverse-hover ${DISABLED_CONTROL}`}
        title={rescheduleDirty ? 'Move this job to the picked date and slot' : 'Pick a different date or slot first'}
        aria-label={`Reschedule job ${vehicleNumber || ''} to the picked date and slot`}
      >
        Reschedule
      </button>
    </div>
  );
}
