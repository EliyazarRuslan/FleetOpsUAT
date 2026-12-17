'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import { useEffect, useState } from 'react';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { useCurrentUserName } from '../_lib/useCurrentUserName';

interface NewJobFormProps {
  date: string;
  timeSlot: string;
  currentCount: number;
  maxSlots?: number;
  onClose: () => void;
  onCreated: () => void;
  /** Columns the form row spans (the host table's column count). */
  colSpan?: number;
}

/** Inline single-row "add a job" form rendered in a table row; fields follow the table's column order. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- small inline form; 3 fields + 2 async-state hooks; reducer would inflate this 26-line form
export default function NewJobForm({ date, timeSlot, currentCount, maxSlots, onClose, onCreated, colSpan = 13 }: NewJobFormProps) {
  // TODO: refactor to useReducer (5 useState — form fields + save/error state)
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [company, setCompany] = useState('');
  const [jobScope, setJobScope] = useState('');
  const [replacementDecision, setReplacementDecision] = useState<'' | 'NEEDED' | 'NONE'>('');
  const jobPic = useCurrentUserName();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Start typing the plate straight away (the combobox owns its input ref).
  useEffect(() => {
    document.getElementById('new-job-vehicle-number')?.focus();
  }, []);

  const save = async () => {
    if (!vehicleNumber.trim() || !replacementDecision) return;
    setError('');

    setSaving(true);
    try {
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, timeSlot, vehicleNumber: vehicleNumber.trim(), company: company.trim(), jobScope: jobScope.trim(), jobPic: jobPic.trim(), replacementDecision }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || 'Failed to add job');
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.data?.movedToWaitlist) {
        toast('Slot is full. Job has been automatically moved to Wait List.');
      }
      onCreated();
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <tr className="bg-[var(--status-success-bg)]/60">
      <td colSpan={colSpan} className="px-4 py-3">
        {/* Escape anywhere in the inline row cancels it (unless saving). */}
        <div
          role="group"
          aria-label="Add a job"
          className="flex flex-wrap items-end gap-3"
          onKeyDown={(e) => {
            // An open combobox menu handles its own Escape (closes the menu only).
            if (e.key !== 'Escape' || saving || e.defaultPrevented) return;
            e.stopPropagation();
            onClose();
          }}
        >
          <div className="min-w-0 flex-1 basis-32">
            <label htmlFor="new-job-pic" className="label-th block mb-1">Job PIC</label>
            <FieldShell locked>
              {/* flat-allow: read-only input */}
              <input id="new-job-pic" value={jobPic} readOnly className="h-9 sm:h-7 w-full min-w-0 rounded-md border border-neutral-200 kit-text-field cursor-default bg-muted-bg px-2 [--field-padding:0.5rem] text-xs text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink" />
            </FieldShell>
          </div>
          {/* Picked from the master lists; a plate or company outside them
              is accepted only via the explicit "Use 'x'" row. */}
          <LookupCombobox
            kind="plate"
            id="new-job-vehicle-number"
            label="Vehicle"
            value={vehicleNumber}
            onChange={setVehicleNumber}
            className="min-w-0 flex-1 basis-32"
          />
          <LookupCombobox
            kind="customer"
            id="new-job-company"
            label="Company"
            pickNoun="company"
            value={company}
            onChange={setCompany}
            className="min-w-0 flex-1 basis-40"
          />
          <LookupCombobox
            kind={timeSlot === 'BREAKDOWN' ? 'recoveryJobType' : 'jobType'}
            id="new-job-scope"
            label="Job scope"
            value={jobScope}
            onChange={setJobScope}
            className="min-w-0 flex-1 basis-40"
          />
          <div className="shrink-0">
            <span className="label-th block mb-1" id="new-job-repl-label">Repl. vehicle<span className="text-[var(--status-danger-fg)]" aria-hidden="true">*</span></span>
            {/* flat-allow: segmented control */}
            <div role="group" aria-labelledby="new-job-repl-label" className="inline-flex h-9 sm:h-7 rounded-md [&>button:first-child]:rounded-l-md [&>button:last-child]:rounded-r-md border border-neutral-200 bg-surface-raised">
              <button
                type="button"
                onClick={() => setReplacementDecision((d) => (d === 'NEEDED' ? '' : 'NEEDED'))}
                aria-pressed={replacementDecision === 'NEEDED'}
                title="Replacement vehicle needed"
                className={`interactive touch-hit inline-flex items-center px-3 text-xs font-semibold ${replacementDecision === 'NEEDED' ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setReplacementDecision((d) => (d === 'NONE' ? '' : 'NONE'))}
                aria-pressed={replacementDecision === 'NONE'}
                title="No replacement needed"
                className={`interactive touch-hit inline-flex items-center border-l border-neutral-200 px-3 text-xs font-semibold ${replacementDecision === 'NONE' ? 'bg-inverse text-on-inverse' : 'text-neutral-700 hover:bg-neutral-50'}`}
              >
                No
              </button>
            </div>
          </div>
          <Button onClick={save} disabled={saving || !vehicleNumber.trim() || !replacementDecision} loading={saving}>
            {saving ? 'Saving...' : 'Add'}
          </Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {maxSlots && <span className="text-xs text-neutral-500">{currentCount}/{maxSlots} booked</span>}
          {error && <span className="text-xs text-[var(--status-danger-fg)] font-semibold">{error}</span>}
        </div>
      </td>
    </tr>
  );
}
