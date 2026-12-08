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
import { buildPayload, postJob, type PostJobResult, type SavedJobKey } from '../_lib/postJob';
import {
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
import { holdOverrideFields } from '@/lib/accidents/holdClient';
import { toast } from '@/components/ui/Toast';
import PreOpenDialog from '@/components/preopen/PreOpenDialog';
import { usePreOpenOverride } from '@/components/preopen/usePreOpenOverride';
import { usePreOpenStatus } from '@/components/preopen/usePreOpenStatus';
import { openRentalDeliveryPlate } from '@/lib/preopen/deliveryPlate';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { preopenHeadline } from '@/lib/preopen/guard';
import { preOpenOverrideFields } from '@/lib/preopen/holdClient';

interface CreateJobModalProps {
  date: string;
  pics: string[];
  onClose: () => void;
  /** Called after a successful create with what the server reported. */
  /** `saved` = the plate and date the job was actually saved under (the form may have changed them). */
  onCreated: (result?: PostJobResult, saved?: SavedJobKey) => void;
  initialSlot?: string;
  /** Prefilled form fields (assistant job draft → Edit). Keys are the form's own. */
  initialForm?: Record<string, string>;
  /** Prefilled workshop/scope rows (assistant job draft → Edit). */
  initialPairs?: ScopePairDraft[];
  /** Recovery/Breakdown flow: same full form, but the Time Slot is locked to
   *  the Breakdown lane and Job PIC becomes a CCR/SRT roster select. */
  breakdownFlow?: boolean;
  /** 'flat' on Command Center. The dialog portals outside the page, so the
   *  caller says which look it takes; unset (Recovery & Breakdown) keeps the cards. */
  layout?: FormLayout;
}

/** Override reasons gathered from the accident-hold and pre-open dialogs. */
interface OverrideReasons {
  accidentReason?: string;
  preOpenReason?: string;
}

/** Full-form modal for adding a job (toolbar Add job; Recovery page's breakdown flow). */
export default function CreateJobModal({ date, onClose, onCreated, initialSlot, initialForm, initialPairs, breakdownFlow = false, layout }: CreateJobModalProps) {
  const currentUserName = useCurrentUserName();
  const workshops = useWorkshops();
  const [form, setForm] = useState<Record<string, string>>(() => ({
    timeSlot: initialCreateSlot(breakdownFlow, initialSlot),
    status: 'PENDING',
    date,
    ...initialForm,
  }));
  // Recovery job types the moment the slot IS Breakdown; suggestions swap live.
  const jobTypes = useJobTypes(scopeCategoryFor(breakdownFlow, form.timeSlot));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const ccrRoster = useCcrRoster(breakdownFlow);
  // Workshop + Job Scope pairs — serialized to workshop_scopes on create.
  const [scopePairs, setScopePairs] = useState<ScopePairDraft[]>(() => (initialPairs?.length ? initialPairs : [{ workshop: '', scope: '' }]));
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
      const payload = buildPayload(form, scopePairs, jobPic, date);
      const result = await postJob({
        ...payload,
        ...holdOverrideFields(reasons.accidentReason),
        ...preOpenOverrideFields(reasons.preOpenReason),
      });
      // Flag off: the warning is never shown, exactly as before.
      if (preopenQcEnabledInBrowserBundle() && result.preOpenWarning) {
        toast.warning(`${preopenHeadline(result.preOpenWarning)}. Job added without QC sign-off.`);
      }
      onCreated(result, { vehicleNumber: form.vehicleNumber ?? '', date: payload.date });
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
