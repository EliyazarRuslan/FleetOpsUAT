'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { fmtDate } from '@/lib/format/date';
import { useCurrentUserName } from '../_lib/useCurrentUserName';
import { useJobTypes } from '../_lib/useJobTypes';
import { useWorkshops } from '../_lib/useWorkshops';
import { useCcrRoster } from '../_lib/useCcrRoster';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { createJobChecks } from '../_lib/jobFormFields';
import {
  cleanScopePairs,
  hasAnyScope,
  resolveJobPic,
  scopeCategoryFor,
  type ScopePairDraft,
} from '../_lib/createJobForm';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from './FleetRecordRails';
import CreateJobModalHeader from './create-job/CreateJobModalHeader';
import VehicleSection, { type LookupState } from './create-job/VehicleSection';
import CustomerSection from './create-job/CustomerSection';
import ScheduleSection from './create-job/ScheduleSection';
import JobDetailsSection from './create-job/JobDetailsSection';
import AssignmentSection from './create-job/AssignmentSection';

interface CreateJobModalProps {
  date: string;
  pics: string[];
  onClose: () => void;
  onCreated: () => void;
  initialSlot?: string;
  /** Recovery/Breakdown flow: same full form, but the Time Slot is locked to
   *  the Breakdown lane and Job PIC becomes a CCR/SRT roster select. */
  breakdownFlow?: boolean;
}

/** Full-form modal for adding a detailing job, used by the toolbar Add Job button. */
export default function CreateJobModal({ date, onClose, onCreated, initialSlot, breakdownFlow = false }: CreateJobModalProps) {
  useLockBodyScroll();
  const currentUserName = useCurrentUserName();
  const workshops = useWorkshops();
  const [form, setForm] = useState<Record<string, string>>(() => ({
    timeSlot: breakdownFlow ? 'BREAKDOWN' : initialSlot || '0930',
    status: 'PENDING',
    date,
  }));
  // Recovery job types the moment the slot IS Breakdown — whether the modal
  // opened in breakdown flow or the CCE picked Breakdown in the Time Slot
  // select; the scope suggestions swap live with the selection.
  const jobTypes = useJobTypes(scopeCategoryFor(breakdownFlow, form.timeSlot));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // CCR/SRT field crew for the Recovery/Breakdown Job PIC select.
  const ccrRoster = useCcrRoster(breakdownFlow);
  // Workshop + Job Scope pairs — serialized to workshop_scopes on create; the
  // API mirrors the legacy job_scope / send_to_workshop columns.
  const [scopePairs, setScopePairs] = useState<ScopePairDraft[]>([{ workshop: '', scope: '' }]);
  const backdropRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, backdropRef, { onEscape: onClose });

  // Job PIC — who owns this job. The vehicle's Fleet CCE wins (filled by the
  // plate lookup into form.jobPic); the logged-in user is the fallback for
  // plates without a fleet record. Editable afterwards from the job's
  // expanded panel on the board.
  const jobPic = resolveJobPic(form.jobPic, currentUserName);

  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));
  const [lookupState, setLookupState] = useState<LookupState>('idle');
  const [fleetInfo, setFleetInfo] = useState<FleetInfo | null>(null);

  // Fleet autofill: on leaving the plate field, pull the vehicle's fleet
  // record and populate empty fields (never clobbers what the user typed).
  async function lookupVehicle(plateRaw: string) {
    const plate = plateRaw.trim().toUpperCase();
    if (!plate) return;
    setLookupState('loading');
    try {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      if (!res.ok) { setLookupState('miss'); setFleetInfo(null); return; }
      const json = await res.json();
      if (!json.success || !json.data) { setLookupState('miss'); setFleetInfo(null); return; }
      const d = json.data as { vehicleModel: string | null; company: string | null; cce: string | null } & FleetInfo;
      setFleetInfo(d);
      setForm((f) => ({
        ...f,
        ...(d.vehicleModel && !f.vehicleModel?.trim() ? { vehicleModel: d.vehicleModel } : {}),
        ...(d.company && !f.company?.trim() ? { company: d.company } : {}),
        // Breakdown flow: Job PIC is a CCR/SRT pick, never the fleet CCE.
        ...(d.cce && !breakdownFlow ? { jobPic: d.cce } : {}),
      }));
      setLookupState('hit');
    } catch {
      setLookupState('miss');
    }
  }

  // Submit gate — required fields must be non-empty before the primary
  // button enables. Keeps the happy path scannable without a ValidationMessage
  // primitive in this pass.
  const hasScope = hasAnyScope(scopePairs);
  const missing = missingFields(createJobChecks(form, hasScope));
  const requiredReady = missing.length === 0;

  async function createJob(overrides: Record<string, string> = {}) {
    setSubmitting(true);
    setError('');
    try {
      // Preserve original payload contract — form.date wins, parent `date`
      // prop is the fallback for older call sites. jobPic is only included
      // once the current user's name has resolved (matches prior behavior).
      const cleanPairs = cleanScopePairs(scopePairs);
      const payload = {
        ...form,
        ...(jobPic ? { jobPic } : {}),
        workshopScopes: JSON.stringify(cleanPairs),
        jobScope: cleanPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · '),
        // A hand-typed Send to Workshop wins over the pairs mirror.
        sendToWorkshop: form.sendToWorkshop?.trim()
          ? form.sendToWorkshop
          : cleanPairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · '),
        date: form.date || date,
        ...overrides,
      };
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.vehicleNumber) { setError('Vehicle number required'); return; }
    if (!hasScope) { setError('Job scope required'); return; }
    await createJob();
  }

  const headerDate = fmtDate(form.date || date);

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4 animate-fade-in backdrop-blur-sm"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- mobile bottom-sheet (items-end) + top-aligned desktop scroll container with sticky header/footer rely on this custom overlay; a native <dialog> would need UA-style resets that risk regressing the tuned layout; matches the suppressed Dialog primitive's rationale
      role="dialog"
      aria-modal="true"
      aria-label={breakdownFlow ? 'Add Recovery/Breakdown job' : 'Add new detailing job'}
    >
      <div className={`w-full ${fleetInfo ? 'max-w-5xl' : 'max-w-2xl'} bg-white shadow-2xl animate-fade-in sm:animate-scale-in rounded-t-2xl sm:rounded-xl sm:mx-4 sm:mb-8 flex flex-col max-h-[90vh] overflow-hidden`}>
        {/* Mobile bottom-sheet grabber */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
          <span className="block h-1 w-10 rounded-full bg-neutral-300" />
        </div>

        <CreateJobModalHeader breakdownFlow={breakdownFlow} headerDate={headerDate} onClose={onClose} />

        <form
          id="create-job-form"
          onSubmit={handleSubmit}
          className="flex flex-col min-h-0 flex-1"
        >
          {/* Scrollable body — sections scroll, sticky footer stays visible */}
          <div className="max-h-[80dvh] overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5 bg-[var(--color-muted-bg)]">
          <div className="flex items-start gap-4">

          {/* Contract & Recall — key fleet-record facts in a left rail,
              mirroring the servicing/compliance rail on the right. */}
          {fleetInfo && <ContractRecallRail info={fleetInfo} />}

          <div className="min-w-0 flex-1 space-y-4">
            <VehicleSection form={form} set={set} lookupState={lookupState} onLookup={lookupVehicle} />
            <CustomerSection form={form} set={set} />
            <ScheduleSection form={form} set={set} breakdownFlow={breakdownFlow} />
            <JobDetailsSection
              form={form}
              set={set}
              workshops={workshops}
              jobTypes={jobTypes}
              scopePairs={scopePairs}
              setScopePairs={setScopePairs}
            />
            <AssignmentSection form={form} set={set} breakdownFlow={breakdownFlow} ccrRoster={ccrRoster} jobPic={jobPic} />

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
          </div>

          {/* Fleet servicing & compliance snapshot — read-only, appears once
              the plate lookup finds a fleet record. */}
          {fleetInfo && <FleetSnapshotRail info={fleetInfo} plate={form.vehicleNumber || ''} />}
          </div>
          </div>

          {/* Sticky footer — sibling of scroll container, stays pinned */}
          <div className="sticky bottom-0 border-t border-[var(--color-warm-border)] bg-white px-5 py-3 flex justify-end gap-2 z-10">
            <SubmitHint id="create-job-missing" missing={missing} className="mr-auto self-center" />
            <Button type="button" variant="command" onClick={onClose}>Cancel</Button>
            <Button
              aria-describedby={requiredReady ? undefined : 'create-job-missing'}
              type="submit"
              variant="primary"
              disabled={submitting || !requiredReady}
              loading={submitting}
            >
              {submitting ? 'Creating…' : 'Create job'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
