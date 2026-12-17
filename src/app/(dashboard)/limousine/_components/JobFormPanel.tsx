'use client';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import type { JobIdPreview } from '../_lib/limousineBookings';
import { assignmentStatusOf } from '../_lib/newJob';
import EditJobHeader from './EditJobHeader';
import JobAttachmentsField from './JobAttachmentsField';
import NewJobAccountFields from './NewJobAccountFields';
import NewJobCostSummary from './NewJobCostSummary';
import PreJobCharges, { type CreditClaim } from './PreJobCharges';
import RouteItinerary from './RouteItinerary';
import type { StatusCompletion } from './RouteItineraryParts';
import SubconQuotes from './SubconQuotes';
import type { JobForm } from './useJobForm';
import type { JobFormMutations } from './useJobFormMutations';

/** Create job, or Generate job card / its card when editing. */
function JobFormFooter({ form, mutations }: { form: JobForm; mutations: JobFormMutations }) {
  const { newJob, editingJob, jobCard, showJobCard } = form;
  const { createJob } = mutations;
  return (
    <div className="mt-4 grid gap-3">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!newJob.ok && <p className="text-xs text-neutral-500">{newJob.errors[0]}</p>}
        {!editingJob && createJob.isError && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{createJob.error.message}</p>}
        {editingJob
          ? <Button type="button" variant="outline" disabled={!jobCard} aria-expanded={showJobCard} aria-controls="lj-job-card" title={jobCard ? 'Job card of this job (as last saved)' : 'Save the job first'} onClick={() => form.setShowJobCard((v) => !v)}>{showJobCard ? 'Hide job card' : 'Generate job card'}</Button>
          : <Button type="button" disabled={!newJob.ok || createJob.isPending} onClick={() => createJob.mutate()}>{createJob.isPending ? 'Creating...' : 'Create job'}</Button>}
      </div>
      {editingJob && jobCard && showJobCard && (
        <div id="lj-job-card" className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3">
          <div className="mb-2 flex items-center justify-between gap-3"><p className="label-th">Job card</p><Button type="button" variant="outline" size="sm" onClick={() => void copyJobCard(form)}>{form.jobCardCopied ? 'Copied' : 'Copy'}</Button></div>
          <pre className="whitespace-pre-wrap break-words font-mono text-sm text-ink">{jobCard}</pre>
        </div>
      )}
    </div>
  );
}

async function copyJobCard(form: JobForm) {
  if (!form.jobCard) return;
  try {
    await navigator.clipboard.writeText(form.jobCard);
    form.setJobCardCopied(true);
  } catch (error) {
    console.error('[limousine] copy job card failed:', error);
  }
}

/** Edit Job: the Completed status option — pickable once the job is Assigned; a Completed job shows it locked. */
function completionOf(form: JobForm): StatusCompletion | undefined {
  const { editingJob } = form;
  if (!editingJob) return undefined;
  const canComplete = assignmentStatusOf(form.account) !== 'Unassigned';
  return {
    completed: editingJob.completed || (form.markCompleted && canComplete),
    saved: editingJob.completed,
    canComplete,
    onToggle: () => form.setMarkCompleted((v) => !v),
  };
}

function creditClaimOf(form: JobForm): CreditClaim | null {
  if (!form.creditClaimable || !form.account.account) return null;
  const available = form.creditAvailability.state === 'ready' && form.creditAvailability.creditsLeft > 0;
  return {
    on: form.claimCredit && available,
    available,
    availability: form.creditAvailability,
    pickupDate: form.creditPickupDate,
    onToggle: () => form.setClaimCredit((v) => !v),
  };
}

/** New Job / Edit Details: Account · Assignment · Pre-Job Charges · Costs on the left, Route on the right. */
export default function JobFormPanel({ form, mutations, jobIdPreview, fromCalendar, onBack }: {
  form: JobForm;
  mutations: JobFormMutations;
  jobIdPreview: JobIdPreview;
  fromCalendar: boolean;
  onBack: () => void;
}) {
  const { editingJob, costs } = form;
  return (
    <div role="tabpanel">
      <section className="card w-full max-w-full p-5" aria-label={editingJob ? undefined : 'Job information'} aria-labelledby={editingJob ? 'new-job-heading' : undefined}>
        {editingJob && <EditJobHeader editingJob={editingJob} form={form} mutations={mutations} fromCalendar={fromCalendar} onBack={onBack} />}
        {/* Create job and Edit Details share one layout; no form element, so Enter never submits. */}
        <div id="lj-job-form" className="w-full">
          <div className="w-full overflow-x-auto"><div className="grid min-w-[1080px] grid-cols-[724px_minmax(340px,1fr)] items-stretch gap-4">
            {/* Left column stretches to the Route's height; Costs fills what's left. */}
            <div className="flex flex-col gap-3">
              <section aria-label="Job ID reference" className="rounded-lg border border-[var(--color-warm-border)] p-3">
                <label htmlFor="lj-new-job-code" className="mb-1.5 block text-xs font-semibold text-ink">Job ID</label>
                <Input id="lj-new-job-code" readOnly value={editingJob ? editingJob.jobCode ?? '—' : jobIdPreview.value} />
              </section>
              <NewJobAccountFields key={form.formKey} initial={form.initialAccount}
                preJobCharges={<PreJobCharges items={form.items} masterContract={costs.masterContractApplies} creditClaim={creditClaimOf(form)}
                  onItems={(patch) => form.setJob((job) => ({ ...job, items: { ...form.items, ...patch } }))} />}
                farmOutQuotes={(pick, selectedId) => <SubconQuotes charges={costs.charges} quotes={costs.subconQuotes} selectedId={selectedId} onSelect={pick} />}
                attachments={<JobAttachmentsField jobId={editingJob?.id ?? null} pending={form.files} onPendingChange={form.setFiles} />}
                onChange={form.setAccountDraft} />
              <NewJobCostSummary className="flex-1" charges={costs.charges} subconCost={costs.subconCost} farmOut={form.farmOut} subconName={form.account.subcon?.name ?? null} />
            </div>
            <RouteItinerary key={form.formKey} initial={form.initialRoute} status={assignmentStatusOf(form.account)} completion={completionOf(form)} onChange={form.setRoute} />
          </div>
          <JobFormFooter form={form} mutations={mutations} /></div>
        </div>
      </section>
    </div>
  );
}
