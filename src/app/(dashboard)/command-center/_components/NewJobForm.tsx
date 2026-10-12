'use client';

import { useEffect, useRef, useState } from 'react';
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
}

/** Inline single-row "add a job" form rendered in a table row. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- small inline form; 3 fields + 2 async-state hooks; reducer would inflate this 26-line form
export default function NewJobForm({ date, timeSlot, currentCount, maxSlots, onClose, onCreated }: NewJobFormProps) {
  // TODO: refactor to useReducer (5 useState — form fields + save/error state)
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [company, setCompany] = useState('');
  const [jobScope, setJobScope] = useState('');
  const [replacementDecision, setReplacementDecision] = useState<'' | 'NEEDED' | 'NONE'>('');
  const jobPic = useCurrentUserName();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const vehicleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    vehicleInputRef.current?.focus();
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
    <tr className="bg-emerald-50/60">
      <td colSpan={11} className="px-4 py-3">
        {/* Escape anywhere in the inline row cancels it (unless saving). */}
        <div
          role="group"
          aria-label="Add a job"
          className="flex flex-wrap items-end gap-3"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || saving) return;
            e.stopPropagation();
            onClose();
          }}
        >
          <div className="min-w-0 flex-1 basis-32">
            <label htmlFor="new-job-vehicle-number" className="label-th block mb-1">Vehicle Number</label>
            <input id="new-job-vehicle-number" ref={vehicleInputRef} value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal" />
          </div>
          <div className="min-w-0 flex-1 basis-40">
            <label htmlFor="new-job-company" className="label-th block mb-1">Company</label>
            <input id="new-job-company" value={company} onChange={(e) => setCompany(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal" />
          </div>
          <div className="min-w-0 flex-1 basis-40">
            <label htmlFor="new-job-scope" className="label-th block mb-1">Job Scope</label>
            <input id="new-job-scope" value={jobScope} onChange={(e) => setJobScope(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal" />
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <label htmlFor="new-job-pic" className="label-th block mb-1">Job PIC</label>
            <input id="new-job-pic" value={jobPic} readOnly className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 px-2 text-xs text-neutral-600 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal" />
          </div>
          <div className="shrink-0">
            <span className="label-th block mb-1" id="new-job-repl-label">Repl. Vehicle<span className="text-red-500" aria-hidden="true">*</span></span>
            <div role="group" aria-labelledby="new-job-repl-label" className="inline-flex h-9 sm:h-7 overflow-hidden rounded-lg border border-neutral-200 bg-white">
              <button
                type="button"
                onClick={() => setReplacementDecision((d) => (d === 'NEEDED' ? '' : 'NEEDED'))}
                aria-pressed={replacementDecision === 'NEEDED'}
                title="Replacement vehicle needed"
                className={`interactive inline-flex items-center px-3 text-xs font-semibold ${replacementDecision === 'NEEDED' ? 'bg-[var(--color-primary)] text-black' : 'text-neutral-700 hover:bg-neutral-50'}`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setReplacementDecision((d) => (d === 'NONE' ? '' : 'NONE'))}
                aria-pressed={replacementDecision === 'NONE'}
                title="No replacement needed"
                className={`interactive inline-flex items-center border-l border-neutral-200 px-3 text-xs font-semibold ${replacementDecision === 'NONE' ? 'bg-charcoal text-white' : 'text-neutral-700 hover:bg-neutral-50'}`}
              >
                No
              </button>
            </div>
          </div>
          <Button onClick={save} disabled={saving || !vehicleNumber.trim() || !replacementDecision} loading={saving}>
            {saving ? 'Saving...' : 'Add'}
          </Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {maxSlots && <span className="text-xs text-neutral-400">{currentCount}/{maxSlots} booked</span>}
          {error && <span className="text-xs text-red-600 font-semibold">{error}</span>}
        </div>
      </td>
    </tr>
  );
}
