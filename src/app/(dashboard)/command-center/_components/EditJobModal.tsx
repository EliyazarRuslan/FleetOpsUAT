'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import type { DetailingJob } from '../_lib/types';
import { s } from '../_lib/constants';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';
import { EDITABLE_JOB_FIELDS, editJobChecks } from '../_lib/jobFormFields';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from './FleetRecordRails';
import VehicleSection from './create-job/VehicleSection';
import CustomerSection from './create-job/CustomerSection';
import JobDetailsSection from './create-job/JobDetailsSection';
import AssignmentSection from './create-job/AssignmentSection';

interface EditJobModalProps {
  job: DetailingJob;
  onClose: () => void;
  onSaved: () => void;
}

/** Job fields editable from this modal — everything on the detail card EXCEPT
 *  Workshop & Job Scope (those stay in the inline paired editor). */
const FIELDS = EDITABLE_JOB_FIELDS;

type FieldKey = (typeof FIELDS)[number];

/**
 * Edit Job modal — renders the SAME sections as Add job (Vehicle / Customer /
 * Job details / Assignment, same order) in `mode="edit"`, pre-filled from the
 * job. Saves only changed fields via PATCH /api/detailing; fields that save
 * does not accept are hidden (see _lib/jobFormFields.ts).
 */
// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive job-edit modal; all fields share form/submit state, mirrors CreateJobModal
export default function EditJobModal({ job, onClose, onSaved }: EditJobModalProps) {
  const [initial] = useState<Record<FieldKey, string>>(
    () => Object.fromEntries(FIELDS.map((k) => [k, s(job[k as keyof DetailingJob] as string | null)])) as Record<FieldKey, string>,
  );
  const [form, setForm] = useState<Record<FieldKey, string>>({ ...initial });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const set = (key: string, val: string) => {
    if ((FIELDS as readonly string[]).includes(key)) setForm((f) => ({ ...f, [key as FieldKey]: val }));
  };
  // The Yes/No decision is read-only here; sections use it to show replacement fields.
  const sectionForm: Record<string, string> = { ...form, replacementDecision: s(job.replacementDecision ?? null) };
  const missing = missingFields(editJobChecks(form));

  // Fleet-record rails (Contract & Recall / servicing snapshot) — same data
  // the Add New Job modal shows, keyed on the plate being edited.
  const plate = form.vehicleNumber.trim().toUpperCase();
  const { data: lookupData } = useQuery<{ success: boolean; data?: FleetInfo | null }>({
    queryKey: ['vehicle-lookup', plate],
    enabled: plate.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      if (!res.ok) throw new Error('Fleet lookup failed');
      return res.json();
    },
  });
  const fleetInfo = lookupData?.success ? lookupData.data ?? null : null;

  const dirty = FIELDS.some((k) => form[k] !== initial[k]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const changed: Record<string, string> = {};
    for (const k of FIELDS) {
      if (form[k] !== initial[k]) changed[k] = form[k];
    }
    if (Object.keys(changed).length === 0) { onClose(); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: job.id, ...changed }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Failed to save');
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to save');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="sheet-bottom"
      size={fleetInfo ? 'full' : 'lg'}
      ariaLabelledBy="edit-job-title"
      dirty={dirty && !submitting}
      header={
        <h2 id="edit-job-title" className="truncate text-base font-semibold text-charcoal">
          {modalTitle('Edit job', s(job.vehicleNumber))}
        </h2>
      }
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
        <form id="edit-job-form" onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="px-4 sm:px-6 py-4 sm:py-5 bg-[var(--color-muted-bg)]">
          <div className="flex items-start gap-4">

          {/* Contract & Recall — same left rail as Add New Job. */}
          {fleetInfo && <ContractRecallRail info={fleetInfo} />}

          <div className="min-w-0 flex-1 space-y-4">

            {/* Same sections and order as Add job; the plate pick re-keys the
                vehicle-lookup query above, so the rails refresh. */}
            <VehicleSection form={sectionForm} set={set} mode="edit" idPrefix="ej" />
            <CustomerSection form={sectionForm} set={set} mode="edit" idPrefix="ej" />
            <JobDetailsSection form={sectionForm} set={set} mode="edit" idPrefix="ej" />
            <AssignmentSection form={sectionForm} set={set} mode="edit" idPrefix="ej" />

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
          </div>

          {/* Servicing & compliance snapshot — same right rail as Add New Job. */}
          {fleetInfo && <FleetSnapshotRail info={fleetInfo} plate={plate} />}
          </div>
          </div>

        </form>
    </Dialog>
  );
}
