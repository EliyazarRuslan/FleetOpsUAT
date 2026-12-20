'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createLimousineJob, deleteBooking, saveEditedJob, unassignBooking } from '../_lib/jobFormRequests';
import { assignmentStatusOf } from '../_lib/newJob';
import type { EditInitial, JobForm } from './useJobForm';

function refreshJobs(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
  void queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
}

/** Unassign clears the saved Assignment: the panels start over from the saved job with it blank (other unsaved edits kept). */
function unassignedInitial(prev: EditInitial, form: JobForm): EditInitial {
  const a = form.account;
  return {
    ...prev,
    account: {
      account: prev.account.account,
      fields: {
        bookedBy: a.bookedBy, passenger: a.passenger, poClientRef: a.poClientRef,
        assignmentType: a.assignmentType, driver: '', car: '', startMileage: '', endMileage: '', subconName: '', vehicleType: '',
      },
    },
    route: form.route,
  };
}

/** Save changes · Create job · Delete · Unassign for the job form. */
export function useJobFormMutations(form: JobForm, { onCreated, onDeleted }: {
  /** A new job was created (the form is already blank). */
  onCreated: (message: string) => void;
  /** The edited job was deleted (Edit Details is already closed). */
  onDeleted: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const { editingJob } = form;

  // Edit Details → Save changes: the same panels and mapping as Create job.
  const saveJob = useMutation({
    mutationFn: () => {
      if (!editingJob) throw new Error('No job is being edited');
      const complete = !editingJob.completed && form.markCompleted && assignmentStatusOf(form.account) !== 'Unassigned';
      return saveEditedJob(editingJob, form.newJob, { farmOut: form.farmOut, subcon: form.account.subcon, cost: form.costs.subconCost }, complete);
    },
    onSuccess: ({ jobCard: card, completed }) => {
      refreshJobs(queryClient);
      form.setJobCard(card); form.closeJobCard();
      // Editing keeps the saved values on screen; otherwise the form clears.
      if (!editingJob) {
        form.resetJobForm();
        form.setCustomerMessage('Job created successfully.');
        return;
      }
      const status = assignmentStatusOf(form.account);
      void queryClient.invalidateQueries({ queryKey: ['limousine-job-subcon-cost', editingJob.id] });
      form.setEditingJob({ ...editingJob, hasJobType: true, completed: editingJob.completed || completed });
      form.setMarkCompleted(false);
      form.setCustomerMessage(editingJob.completed ? 'Job updated — still Completed.' : completed ? 'Job updated — Completed.' : status === 'Unassigned' ? 'Job updated — Unassigned until every Assignment field is filled.' : `Job updated — ${status}.`);
    },
  });

  const createJob = useMutation({
    mutationFn: () => createLimousineJob({
      job: form.newJob, claimingCredit: form.claimingCredit, charges: form.costs.charges,
      farmOut: form.farmOut, subcon: form.account.subcon, subconCost: form.costs.subconCost, files: form.files,
    }),
    onSuccess: ({ jobCode, warnings }) => {
      refreshJobs(queryClient);
      // A claimed credit changes the contract's balance (New Job and Master Contracts).
      void queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates-effective'] });
      void queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rate-period'] });
      form.resetJobForm();
      onCreated(`Job ${jobCode ? `#${jobCode} ` : ''}created${warnings.length ? ` — ${warnings.join('; ')}.` : '.'}`);
    },
  });

  const deleteJob = useMutation({
    mutationFn: deleteBooking,
    onSuccess: () => {
      refreshJobs(queryClient);
      const code = editingJob?.jobCode;
      stopEditing();
      onDeleted(code ? `Job #${code} deleted.` : 'Job deleted.');
    },
  });

  /** Unassign: the server clears the stored Job type; the form's Job type follows. */
  const unassignJob = useMutation({
    mutationFn: unassignBooking,
    onSuccess: () => {
      refreshJobs(queryClient);
      const prev = form.editInitial;
      const next = prev ? unassignedInitial(prev, form) : null;
      form.setEditInitial(next);
      form.restartPanels(next);
      void queryClient.invalidateQueries({ queryKey: ['limousine-job-subcon-cost'] });
      form.setEditingJob((current) => (current ? { ...current, hasJobType: false } : current));
      form.setCustomerMessage('Job unassigned — Job type cleared.');
    },
  });

  /** Close Edit Details: a blank form, no job card, no results shown. */
  function stopEditing() {
    form.setEditingJob(null); form.resetJobForm(); form.setJobCard(null); form.setShowJobCard(false); form.setCustomerMessage('');
    saveJob.reset(); deleteJob.reset(); unassignJob.reset();
  }

  return { saveJob, createJob, deleteJob, unassignJob, stopEditing };
}

export type JobFormMutations = ReturnType<typeof useJobFormMutations>;
