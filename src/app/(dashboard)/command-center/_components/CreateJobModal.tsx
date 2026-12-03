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
import { toast } from '@/components/ui/Toast';
import PreOpenDialog from '@/components/preopen/PreOpenDialog';
import { usePreOpenOverride } from '@/components/preopen/usePreOpenOverride';
import { usePreOpenStatus } from '@/components/preopen/usePreOpenStatus';
import { openRentalDeliveryPlate } from '@/lib/preopen/deliveryPlate';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { preopenHeadline, type PreopenState } from '@/lib/preopen/guard';
import { preOpenOverrideFields, throwIfPreOpenRequired } from '@/lib/preopen/holdClient';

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

/** Override reasons gathered from the accident-hold and pre-open dialogs. */
interface OverrideReasons {
  accidentReason?: string;
  preOpenReason?: string;
}

/** Resolves with the pre-open warn-mode state when the job went ahead without a QC sign-off. */
async function postJob(payload: Record<string, unknown>): Promise<PreopenState | null> {
  const res = await fetch('/api/detailing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throwIfHoldConflict(res, d);
    throwIfPreOpenRequired(res, d);
    throw new Error((d as { error?: string }).error || 'Failed to add the job');
  }
  // Flag off: the success body is not read, exactly as before.
  if (!preopenQcEnabledInBrowserBundle()) return null;
  const ok = (await res.json().catch(() => ({}))) as { preOpenWarning?: PreopenState };
  return ok.preOpenWarning ?? null;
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
  // Pre-open hint — only the own vehicle an Open Rental job delivers (never the replacement, E6).
  const preOpen = usePreOpenStatus(openRentalDeliveryPlate(form.timeSlot, form));
  const preOpenFlow = usePreOpenOverride();

  // Job PIC: the vehicle's Fleet CCE wins, else the logged-in user.
  const jobPic = resolveJobPic(form.jobPic, currentUserName);
  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));
  const missing = missingFields(createJobChecks(form, hasAnyScope(scopePairs)));

  async function submit(reasons: OverrideReasons = {}) {
    setSubmitting(true);
    setError('');
    try {
      const preOpenWarning = await postJob({
        ...buildPayload(form, scopePairs, jobPic, date),
        ...holdOverrideFields(reasons.accidentReason),
        ...preOpenOverrideFields(reasons.preOpenReason),
      });
      if (preOpenWarning) toast.warning(`${preopenHeadline(preOpenWarning)}. Job added without QC sign-off.`);
      onCreated();
    } catch (err) {
      if (holdFlow.catchHold(err, (reason) => void submit({ ...reasons, accidentReason: reason }))) return;
      if (preOpenFlow.catchPreOpen(err, (reason) => void submit({ ...reasons, preOpenReason: reason }))) return;
      setError(err instanceof Error ? err.message : 'Failed to add the job');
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
            <VehicleSection form={form} set={set} lookupState={lookupState} onLookup={lookupVehicle} accidentHold={accidentHold} preOpenState={preOpen} layout={layout} />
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
      <PreOpenDialog state={preOpenFlow.dialog} loading={submitting} />
    </>
  );
}
