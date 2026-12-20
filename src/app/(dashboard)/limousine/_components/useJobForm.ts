'use client';

import { useState } from 'react';
import { noAdditionalItems, parseLimousineNotes } from '@/lib/limousineTrip';
import { EMPTY_JOB_FORM, jobCardOfBooking, jobFormOf, dropoffDateOf, type Booking, type JobFormFields } from '../_lib/limousineBookings';
import { emptyNewJobAccount, emptyNewJobRoute, newJobFromSaved, type NewJobAccount, type NewJobExtras, type NewJobRoute } from '../_lib/newJob';
import { accountDraftOf, type AccountMatch, type NewJobAccountInitial } from '../_lib/newJobAccountDraft';
import { routeDraftOf, routeOfDraft } from '../_lib/routeDraft';
import { useJobPricing } from './useJobPricing';

/** The job open in Edit Details (its id + fixed code). `completed`: it stays Completed (no Unassign / Delete). */
export interface EditingJob { id: string; jobCode: string | null; hasJobType: boolean; completed: boolean }
/** Edit Details: the saved job, as the panels' starting values. */
export interface EditInitial { account: NewJobAccountInitial; route: NewJobRoute; extras: NewJobExtras }

/** What the Route panel reports for a starting route (it starts from it, then reports its own view of it). */
const routeDraftFrom = (route: NewJobRoute) => routeOfDraft(routeDraftOf(route));

/**
 * New Job / Edit Details: the job's own fields, the drafts the Account · Assignment
 * and Route panels report, the booking they build, and its live price + subcon cost.
 */
export function useJobForm() {
  const [job, setJob] = useState<JobFormFields>(EMPTY_JOB_FORM);
  const [editingJob, setEditingJob] = useState<EditingJob | null>(null);
  const [customerMessage, setCustomerMessage] = useState('');
  // Job card of the job being edited (null until it has one).
  const [jobCard, setJobCard] = useState<string | null>(null);
  const [showJobCard, setShowJobCard] = useState(false);
  const [jobCardCopied, setJobCardCopied] = useState(false);
  // As the panels report it; a saved Farm-Out source links by name below.
  const [accountDraft, setAccountDraft] = useState<NewJobAccount>(emptyNewJobAccount);
  const [route, setRoute] = useState<NewJobRoute>(emptyNewJobRoute);
  // Remounts the panels so they start over from `initial`.
  const [formKey, setFormKey] = useState(0);
  // New job: picked files, uploaded by Create job once the job exists.
  const [files, setFiles] = useState<File[]>([]);
  const [editInitial, setEditInitial] = useState<EditInitial | null>(null);
  // New Transfer job only: pay its base fare with one of the Master contract's Limousine credits.
  const [claimCredit, setClaimCredit] = useState(false);
  // Edit Job: Status → Completed picked; Save changes marks the job Completed.
  const [markCompleted, setMarkCompleted] = useState(false);

  const items = job.items ?? noAdditionalItems;
  const pricing = useJobPricing({ accountDraft, route, items, extras: editingJob ? editInitial?.extras : undefined, editing: Boolean(editingJob), claimCredit });

  /** The panels start over (remount) from `initial`; the drafts are what they will report. */
  function restartPanels(initial: EditInitial | null) {
    setAccountDraft(accountDraftOf(initial?.account));
    setRoute(initial ? routeDraftFrom(initial.route) : emptyNewJobRoute());
    setFormKey((k) => k + 1);
  }

  /** Blank Account / Assignment / Route panels (and Pre-Job Charges). */
  function resetJobForm() {
    setJob(EMPTY_JOB_FORM); setEditInitial(null); setFiles([]); setClaimCredit(false); setMarkCompleted(false);
    restartPanels(null);
  }

  function closeJobCard() { setShowJobCard(false); setJobCardCopied(false); }

  /** Open a stored job, every field prefilled from what was saved. The account is re-linked by id; if it is gone the CCE picks one again. */
  function startEdit(item: Booking, stored: AccountMatch | null, completed: boolean) {
    const p = parseLimousineNotes(item.notes);
    setJob(jobFormOf(item));
    setEditingJob({ id: item.id, jobCode: p.jobCode, hasJobType: Boolean(p.jobType), completed });
    setMarkCompleted(false);
    const saved = newJobFromSaved(p, jobFormOf(item).pickupDate, dropoffDateOf(item));
    const initial = { account: { account: stored, fields: saved.account }, route: saved.route, extras: saved.extras };
    setEditInitial(initial);
    restartPanels(initial);
    setJobCard(jobCardOfBooking(item));
    closeJobCard();
    setCustomerMessage(stored ? '' : 'The saved account was not found — select the customer again.');
  }

  return {
    job, setJob, items, editingJob, setEditingJob, customerMessage, setCustomerMessage,
    jobCard, setJobCard, showJobCard, setShowJobCard, jobCardCopied, setJobCardCopied, closeJobCard,
    ...pricing, route, setAccountDraft, setRoute, formKey, files, setFiles, editInitial, setEditInitial,
    claimCredit, setClaimCredit, markCompleted, setMarkCompleted,
    initialAccount: editingJob ? editInitial?.account : undefined,
    initialRoute: editingJob ? editInitial?.route : undefined,
    resetJobForm, startEdit, restartPanels,
    /** The form comes into view: the panels start over from the job's saved values (or blank). */
    showForm: () => restartPanels(editingJob ? editInitial : null),
  };
}

export type JobForm = ReturnType<typeof useJobForm>;
