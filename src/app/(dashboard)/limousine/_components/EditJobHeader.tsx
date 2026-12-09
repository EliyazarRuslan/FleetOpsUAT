'use client';

import Button from '@/components/ui/Button';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import StatusBadge from '@/components/ui/StatusBadge';
import type { JobFormMutations } from './useJobFormMutations';
import type { EditingJob, JobForm } from './useJobForm';

function EditJobActions({ editingJob, form, mutations, backLabel, onBack }: {
  editingJob: EditingJob; form: JobForm; mutations: JobFormMutations; backLabel: string; onBack: () => void;
}) {
  const { saveJob, unassignJob, deleteJob } = mutations;
  const { newJob } = form;
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={!newJob.ok || saveJob.isPending} title={newJob.ok ? undefined : newJob.errors[0]} onClick={() => { form.setCustomerMessage(''); saveJob.mutate(); }}>
        {saveJob.isPending ? 'Saving...' : 'Save changes'}
      </Button>
      <Button type="button" variant="outline" onClick={onBack}>{backLabel}</Button>
      {/* A Completed job stays Completed — no Unassign / Delete. */}
      {!editingJob.completed && (
        <>
          <Button type="button" variant="outline" disabled={!editingJob.hasJobType} loading={unassignJob.isPending}
            title={editingJob.hasJobType ? 'Clear the Job type — the job becomes Unassigned' : 'Already unassigned'} onClick={() => unassignJob.mutate(editingJob.id)}>
            Unassign
          </Button>
          <HoldToConfirmButton onConfirm={() => deleteJob.mutate(editingJob.id)} loading={deleteJob.isPending} />
        </>
      )}
    </div>
  );
}

/** Edit Details: Save · Back · Unassign · Delete at the top (Delete away from Save), and their results. */
export default function EditJobHeader({ editingJob, form, mutations, fromCalendar, onBack }: {
  editingJob: EditingJob;
  form: JobForm;
  mutations: JobFormMutations;
  fromCalendar: boolean;
  onBack: () => void;
}) {
  const { saveJob, unassignJob, deleteJob } = mutations;
  const actionError = deleteJob.error?.message ?? unassignJob.error?.message;
  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-th">{editingJob.completed ? 'Completed job' : 'Existing job'}</p>
          <h2 id="new-job-heading" className="mt-1 flex items-center gap-2 text-lg font-semibold text-ink">Edit Job{editingJob.completed && <StatusBadge status="Completed" tone="success" size="sm" />}</h2>
        </div>
        <EditJobActions editingJob={editingJob} form={form} mutations={mutations} backLabel={fromCalendar ? 'Back to calendar' : 'Back to jobs'} onBack={onBack} />
      </div>
      {(deleteJob.isError || unassignJob.isError) && <p className="text-xs text-[var(--status-danger-fg)]">{actionError}</p>}
      {/* Save changes sits up here, so its result shows here too. */}
      {(saveJob.isError || form.customerMessage) && (
        <p role="status" className={`text-xs ${saveJob.isError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>
          {saveJob.isError ? saveJob.error.message : form.customerMessage}
        </p>
      )}
    </div>
  );
}
