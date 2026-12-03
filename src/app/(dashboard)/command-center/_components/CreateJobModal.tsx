'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { fmtDate } from '@/lib/format/date';
import { useCurrentUserName } from '../_lib/useCurrentUserName';
import { useJobTypes } from '../_lib/useJobTypes';
import { useWorkshops } from '../_lib/useWorkshops';
import { useCcrRoster } from '../_lib/useCcrRoster';
import { useFleetAutofill } from '../_lib/useFleetAutofill';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { createJobChecks } from '../_lib/jobFormFields';
import {
  cleanScopePairs,
  hasAnyScope,
  initialCreateSlot,
  isCreateDirty,
  resolveJobPic,
  scopeCategoryFor,
  type ScopePairDraft,
} from '../_lib/createJobForm';
import JobFormBody from './create-job/JobFormBody';
import VehicleSection from './create-job/VehicleSection';
import CustomerSection from './create-job/CustomerSection';
import ScheduleSection from './create-job/ScheduleSection';
import JobDetailsSection from './create-job/JobDetailsSection';
import AssignmentSection from './create-job/AssignmentSection';
import type { FormLayout } from './create-job/sectionStyles';
import AccidentHoldDialog from '@/components/accidents/hold/AccidentHoldDialog';
import { useAccidentHold } from '@/components/accidents/hold/useAccidentHold';
import { useHoldOverride } from '@/components/accidents/hold/useHoldOverride';
import { dispatchedJobPlates } from '@/lib/accidents/dispatchPlates';
import { holdOverrideFields, throwIfHoldConflict } from '@/lib/accidents/holdClient';

interface CreateJobModalProps {
  date: string;
  pics: string[];
  onClose: () => void;
  onCreated: () => void;
  initialSlot?: string;
  /** Recovery/Breakdown flow: same full form, but the Time Slot is locked to
   *  the Breakdown lane and Job PIC becomes a CCR/SRT roster select. */
  breakdownFlow?: boolean;
  /** 'flat' on Command Center. The dialog portals outside the page, so the
   *  caller says which look it takes; unset (Recovery & Breakdown) keeps the cards. */
  layout?: FormLayout;
}

/** POST body: the form plus the workshop/scope pairs and their legacy mirrors. */
function buildPayload(form: Record<string, string>, pairs: ScopePairDraft[], jobPic: string, date: string) {
  const cleanPairs = cleanScopePairs(pairs);
  return {
    ...form,
    ...(jobPic ? { jobPic } : {}),
    workshopScopes: JSON.stringify(cleanPairs),
    jobScope: cleanPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · '),
    // A hand-typed Send to Workshop wins over the pairs mirror.
    sendToWorkshop: form.sendToWorkshop?.trim()
      ? form.sendToWorkshop
      : cleanPairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · '),
    // form.date wins; the board date is the fallback for older call sites.
    date: form.date || date,
  };
}

async function postJob(payload: Record<string, unknown>): Promise<void> {
  const res = await fetch('/api/detailing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throwIfHoldConflict(res, d);
    throw new Error((d as { error?: string }).error || 'Failed to add the job');
  }
}

/** Full-form modal for adding a job (toolbar Add job; Recovery page's breakdown flow). */
export default function CreateJobModal({ date, onClose, onCreated, initialSlot, breakdownFlow = false, layout }: CreateJobModalProps) {
  const currentUserName = useCurrentUserName();
  const workshops = useWorkshops();
  const [form, setForm] = useState<Record<string, string>>(() => ({
    timeSlot: initialCreateSlot(breakdownFlow, initialSlot),
    status: 'PENDING',
    date,
  }));
  // Recovery job types the moment the slot IS Breakdown; suggestions swap live.
  const jobTypes = useJobTypes(scopeCategoryFor(breakdownFlow, form.timeSlot));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const ccrRoster = useCcrRoster(breakdownFlow);
  // Workshop + Job Scope pairs — serialized to workshop_scopes on create.
  const [scopePairs, setScopePairs] = useState<ScopePairDraft[]>([{ workshop: '', scope: '' }]);
  const { lookupState, fleetInfo, lookupVehicle } = useFleetAutofill(setForm, breakdownFlow);
  // Booking guard hint — only when this job hands the plate out (Open Rental).
  const accidentHold = useAccidentHold(dispatchedJobPlates(form.timeSlot, form)[0]);
  const holdFlow = useHoldOverride();

  // Job PIC: the vehicle's Fleet CCE wins, else the logged-in user.
  const jobPic = resolveJobPic(form.jobPic, currentUserName);
  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));
  const missing = missingFields(createJobChecks(form, hasAnyScope(scopePairs)));

  async function submit(overrideReason?: string) {
    setSubmitting(true);
    setError('');
    try {
      await postJob({ ...buildPayload(form, scopePairs, jobPic, date), ...holdOverrideFields(overrideReason) });
      onCreated();
    } catch (err) {
      if (!holdFlow.catchHold(err, (reason) => void submit(reason))) {
        setError(err instanceof Error ? err.message : 'Failed to add the job');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (missing.length > 0) return;
    void submit();
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={modalTitle(breakdownFlow ? 'Add recovery/breakdown job' : 'Add job', form.vehicleNumber)}
        description={`For ${fmtDate(form.date || date)}`}
        size={fleetInfo ? 'xl' : 'lg'}
        padded={false}
        dirty={isCreateDirty(form, scopePairs) && !submitting}
        footer={
          <ModalFooter
            primaryLabel={submitting ? 'Adding…' : 'Add job'}
            form="create-job-form"
            loading={submitting}
            disabled={missing.length > 0}
            hint={<SubmitHint id="create-job-missing" missing={missing} />}
            primaryDescribedBy={missing.length ? 'create-job-missing' : undefined}
          />
        }
      >
        <form id="create-job-form" onSubmit={handleSubmit}>
          <JobFormBody fleetInfo={fleetInfo} plate={form.vehicleNumber || ''} error={error} layout={layout}>
            <VehicleSection form={form} set={set} lookupState={lookupState} onLookup={lookupVehicle} accidentHold={accidentHold} layout={layout} />
            <ScheduleSection form={form} set={set} breakdownFlow={breakdownFlow} layout={layout} />
            <CustomerSection form={form} set={set} layout={layout} />
            <JobDetailsSection
              form={form}
              set={set}
              layout={layout}
              workshops={workshops}
              jobTypes={jobTypes}
              scopePairs={scopePairs}
              setScopePairs={setScopePairs}
            />
            <AssignmentSection form={form} set={set} breakdownFlow={breakdownFlow} ccrRoster={ccrRoster} jobPic={jobPic} layout={layout} />
          </JobFormBody>
        </form>
      </Modal>
      <AccidentHoldDialog state={holdFlow.dialog} loading={submitting} />
    </>
  );
}
