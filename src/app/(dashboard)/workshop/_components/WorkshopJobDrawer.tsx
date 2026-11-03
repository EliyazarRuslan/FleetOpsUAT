'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import StatusBadge from '@/components/ui/StatusBadge';
import CaseHeader from '@/components/ui/case/CaseHeader';
import CaseDetail from '@/components/ui/case/CaseDetail';
import CaseSection from '@/components/ui/case/CaseSection';
import { useCaseEdit } from '@/components/ui/case/useCaseEdit';
import WorkshopHistoryPanel from '@/components/fleet/WorkshopHistoryPanel';
import { fmtDate, fmtDateTime } from '@/lib/format/date';
import { fmtInt, fmtMoney } from '@/lib/format/number';
import { statusLabel } from '@/lib/status/statusTone';
import JobQuotations from './JobQuotations';
import { transitionActions, type JobRowActions } from './jobRowActions';
import { jobPlanPayload, jobPlanValues } from './jobDetail';
import { durationDays, formatDurationDays, repairTypeLabel, type WorkshopJob } from './workshopJobs';

interface WorkshopJobDrawerProps {
  /** The selected job; null keeps the drawer closed. */
  job: WorkshopJob | null;
  onClose: () => void;
  /** PATCH /api/workshop — awaited so a failed save keeps the edit open. */
  onSave: (id: string, payload: Record<string, unknown>) => Promise<unknown>;
  actions: Pick<JobRowActions, 'onUpdate' | 'onCustomerUpdate'>;
  canEdit: boolean;
}

/** Escape / backdrop reach the drawer even while a dialog opened from it is on top — only the topmost may close. */
function anotherDialogOnTop(): boolean {
  return document.querySelectorAll('[aria-modal="true"]').length > 1;
}

function DrawerHeader({ job, actions }: { job: WorkshopJob; actions: WorkshopJobDrawerProps['actions'] }) {
  const plate = job.vehicle.vehicleNumber;
  return (
    <CaseHeader
      eyebrow="Workshop job"
      plate={plate}
      model={job.vehicle.model}
      status={<StatusBadge status={job.status} size="sm" />}
      meta={<span className="text-xs text-neutral-600">{repairTypeLabel(job.repairType)} · {formatDurationDays(durationDays(job))} in workshop</span>}
      primaryAction={{ label: 'Send update', ariaLabel: `Send WhatsApp customer update for ${plate}`, onClick: () => actions.onCustomerUpdate(job) }}
      menu={transitionActions(job, actions.onUpdate)}
    />
  );
}

function JobFacts({ job }: { job: WorkshopJob }) {
  return (
    <CaseSection
      title="Job"
      fields={[
        { key: 'workshop', label: 'Workshop', value: job.workshopName },
        { key: 'repairType', label: 'Repair type', value: repairTypeLabel(job.repairType) },
        { key: 'status', label: 'Status', value: statusLabel(job.status) },
        { key: 'checkedIn', label: 'Checked in', value: fmtDateTime(job.checkedInAt) },
        { key: 'completed', label: 'Completed', value: fmtDateTime(job.completedAt) },
        { key: 'workOrder', label: 'Work order', value: job.workOrderNumber },
        { key: 'mileageIn', label: 'Mileage in', value: job.mileageIn ? `${fmtInt(job.mileageIn)} km` : null },
        { key: 'quote', label: 'Latest quote', value: job.quotationAmount ? fmtMoney(job.quotationAmount) : null },
        { key: 'cce', label: 'CCE', value: job.vehicle.cceOwner },
        { key: 'createdBy', label: 'Checked in by', value: job.createdBy?.fullName },
        { key: 'notes', label: 'Notes', value: job.notes, wide: true },
      ]}
    />
  );
}

/**
 * Workshop job detail as a right-side drawer (plate click or "Open job
 * details"): facts, the editable plan (est. ready, next job), the job's
 * quotations and the vehicle's workshop history. Closing with unsaved edits
 * asks first.
 */
export default function WorkshopJobDrawer({ job, onClose, onSave, actions, canEdit }: WorkshopJobDrawerProps) {
  const [quoteDirty, setQuoteDirty] = useState(false);
  const plan = useCaseEdit({
    scope: job?.id ?? null,
    values: job ? jobPlanValues(job) : {},
    onSave: async (changes) => {
      if (job) await onSave(job.id, jobPlanPayload(changes));
    },
  });
  const close = () => { plan.cancel(); setQuoteDirty(false); onClose(); };
  const requestClose = () => { if (!anotherDialogOnTop()) close(); };

  return (
    <Dialog
      isOpen={job !== null}
      onClose={requestClose}
      variant="drawer-right"
      className="sm:max-w-2xl"
      ariaLabel={job ? `Workshop job ${job.vehicle.vehicleNumber}` : 'Workshop job'}
      header={job ? <DrawerHeader job={job} actions={actions} /> : null}
      dirty={plan.dirty || quoteDirty}
    >
      {job && (
        <CaseDetail>
          <JobFacts job={job} />
          <CaseSection
            title="Plan"
            edit={plan}
            canEdit={canEdit}
            fields={[
              { key: 'estimatedReadyAt', label: 'Est. ready', value: job.estimatedReadyAt ? fmtDate(job.estimatedReadyAt) : 'Not set', edit: { kind: 'date' } },
              { key: 'nextWorkshopJob', label: 'Next job', value: job.nextWorkshopJob ?? 'None planned', edit: { kind: 'text' } },
            ]}
          />
          <CaseSection title="Quotations">
            <JobQuotations key={job.id} jobId={job.id} onDirtyChange={setQuoteDirty} />
          </CaseSection>
          <CaseSection title="Workshop history">
            <WorkshopHistoryPanel vehicleNumber={job.vehicle.vehicleNumber} />
          </CaseSection>
        </CaseDetail>
      )}
    </Dialog>
  );
}
