'use client';

import { useEditableFields } from '@/hooks/useEditableFields';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import type { DetailingJob, JobDetailResponse } from '../_lib/types';
import { s } from '../_lib/constants';
import { EDITABLE_JOB_FIELDS, editJobChecks, type EditableJobField } from '../_lib/jobFormFields';
import type { FleetInfo } from './FleetRecordRails';
import JobFormBody from './create-job/JobFormBody';
import VehicleSection from './create-job/VehicleSection';
import ScheduleSection from './create-job/ScheduleSection';
import CustomerSection from './create-job/CustomerSection';
import JobDetailsSection from './create-job/JobDetailsSection';
import AssignmentSection from './create-job/AssignmentSection';
import { SECTION_CLS, SECTION_TITLE_CLS } from './create-job/sectionStyles';

interface EditJobModalProps {
  job: DetailingJob;
  onClose: () => void;
  onSaved: () => void;
}

type FormRecord = Record<EditableJobField, string>;
const SCHEDULE_KEYS: readonly EditableJobField[] = ['jobDate', 'timeSlot'];

/** The job's saved values. The board row has no date/slot, so those come from
 *  GET /api/detailing?id= (the detail panel's query) once it lands. */
function initialValues(job: DetailingJob, lane: JobDetailResponse['data'] | undefined): FormRecord {
  const base = Object.fromEntries(
    EDITABLE_JOB_FIELDS.map((k) => [k, s(job[k as keyof DetailingJob] as string | null)]),
  ) as FormRecord;
  return { ...base, jobDate: lane?.jobDate ?? '', timeSlot: lane?.timeSlot ?? '' };
}

function useJobLane(id: string) {
  return useQuery<JobDetailResponse>({
    queryKey: ['detailing-job', id],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?id=${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error('Failed to load the job');
      return res.json();
    },
  });
}

function useFleetRecord(plate: string): FleetInfo | null {
  const { data } = useQuery<{ success: boolean; data?: FleetInfo | null }>({
    queryKey: ['vehicle-lookup', plate],
    enabled: plate.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      if (!res.ok) throw new Error('Fleet lookup failed');
      return res.json();
    },
  });
  return data?.success ? data.data ?? null : null;
}

async function patchJob(id: string, changed: Partial<FormRecord>): Promise<void> {
  const res = await fetch('/api/detailing', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...changed }),
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as { error?: string }).error || 'Failed to save');
  }
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(json.error || 'Failed to save');
}

/**
 * Edit job — the SAME sections in the same order as Add job (Vehicle,
 * Schedule, Customer, Job details, Assignment) in `mode="edit"`, pre-filled
 * from the job. Saves only changed fields via PATCH /api/detailing; fields
 * that save does not take are hidden (see _lib/jobFormFields.ts).
 */
export default function EditJobModal({ job, onClose, onSaved }: EditJobModalProps) {
  const queryClient = useQueryClient();
  const lane = useJobLane(job.id);
  const initial = initialValues(job, lane.data?.data);
  // Only edited keys live in state; everything else reads the saved value,
  // so the schedule fills in once the lane query lands.
  const [edits, setEdits] = useState<Partial<FormRecord>>({});
  const form: FormRecord = { ...initial, ...edits };
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const set = (key: string, val: string) => {
    const field = (key === 'date' ? 'jobDate' : key) as EditableJobField;
    if ((EDITABLE_JOB_FIELDS as readonly string[]).includes(field)) setEdits((e) => ({ ...e, [field]: val }));
  };
  // Sections read `date`; the Yes/No decision is read-only here.
  const sectionForm: Record<string, string> = { ...form, date: form.jobDate, replacementDecision: s(job.replacementDecision ?? null) };
  const scheduleReady = lane.isSuccess;
  const missing = scheduleReady ? missingFields(editJobChecks(form)) : [];
  const editable = useEditableFields('detailing');
  const agreementReadOnly = editable !== null && !editable.has('agreementNo');
  const changed = Object.fromEntries(
    EDITABLE_JOB_FIELDS.filter((k) => (k !== 'agreementNo' || !agreementReadOnly)
      && form[k] !== initial[k] && (scheduleReady || !SCHEDULE_KEYS.includes(k))).map((k) => [k, form[k]]),
  ) as Partial<FormRecord>;
  const dirty = Object.keys(changed).length > 0;
  const plate = form.vehicleNumber.trim().toUpperCase();
  const fleetInfo = useFleetRecord(plate);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) { onClose(); return; }
    setSubmitting(true);
    setError('');
    try {
      await patchJob(job.id, changed);
      await queryClient.invalidateQueries({ queryKey: ['detailing-job', job.id] });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={modalTitle('Edit job', s(job.vehicleNumber))}
      size={fleetInfo ? 'xl' : 'lg'}
      padded={false}
      dirty={dirty && !submitting}
      footer={
        <ModalFooter
          primaryLabel={submitting ? 'Saving…' : 'Save changes'}
          form="edit-job-form"
          loading={submitting}
          disabled={!dirty || missing.length > 0}
          hint={<SubmitHint id="edit-job-missing" missing={missing} />}
          primaryDescribedBy={missing.length ? 'edit-job-missing' : undefined}
        />
      }
    >
      <form id="edit-job-form" onSubmit={handleSubmit}>
        {/* Edit job opens from Command Center only, so it always takes the flat look. */}
        <JobFormBody fleetInfo={fleetInfo} plate={plate} error={error} layout="flat">
          <VehicleSection agreementReadOnly={agreementReadOnly} savedAgreement={job} form={sectionForm} set={set} mode="edit" idPrefix="ej" layout="flat" />
          {scheduleReady
            ? <ScheduleSection form={sectionForm} set={set} mode="edit" idPrefix="ej" layout="flat" />
            : <ScheduleStatus failed={lane.isError} />}
          <CustomerSection form={sectionForm} set={set} mode="edit" idPrefix="ej" layout="flat" />
          <JobDetailsSection form={sectionForm} set={set} mode="edit" idPrefix="ej" layout="flat" />
          <AssignmentSection form={sectionForm} set={set} mode="edit" idPrefix="ej" layout="flat" />
        </JobFormBody>
      </form>
    </Modal>
  );
}

/** Placeholder section while the job's date/slot load (or if that load fails). */
function ScheduleStatus({ failed }: { failed: boolean }) {
  return (
    <section className={SECTION_CLS} aria-label="Schedule">
      <h3 className={SECTION_TITLE_CLS}>Schedule</h3>
      <p className="mt-2 text-xs text-neutral-500">
        {failed ? 'Could not load the date and time slot. Reschedule from the job row instead.' : 'Loading date and time slot…'}
      </p>
    </section>
  );
}
