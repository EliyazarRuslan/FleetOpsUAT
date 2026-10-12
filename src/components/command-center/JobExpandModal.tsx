'use client';

import AttachmentGrid from './AttachmentGrid';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';

export interface JobExpandData {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobScope: string | null;
  jobPic: string | null;
  status: string;
  taskStatus?: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel?: string | null;
  rplVehLocation?: string | null;
  pickUpBy?: string | null;
  retBy?: string | null;
  remarks?: string | null;
  contactNumber?: string | null;
  username?: string | null;
  address?: string | null;
  sendToWorkshop?: string | null;
  jobTime?: string | null;
  timeSlotLabel?: string | null;
  photoUrls?: string[];
}

interface Props {
  job: JobExpandData;
  onClose: () => void;
  onEdit?: (jobId: string) => void;
}

/**
 * Board card detail: the job card blown up into a read-only field grid on the
 * standard Modal (Escape, backdrop or X closes). "Edit in table" hands off to
 * the planner table.
 */
export default function JobExpandModal({ job, onClose, onEdit }: Props) {
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      padded={false}
      title={modalTitle('View job', job.vehicleNumber)}
      description={[job.timeSlotLabel, job.vehicleModel].filter(Boolean).join(' · ') || undefined}
      footer={
        onEdit && (
          <ModalFooter
            showCancel={false}
            primaryLabel="Edit in table"
            onPrimary={() => {
              onEdit(job.id);
              onClose();
            }}
          />
        )
      }
    >
      <JobExpandBadges job={job} />
      <JobExpandFields job={job} />
    </Modal>
  );
}

/** Status and task badges above the field grid. */
function JobExpandBadges({ job }: { job: JobExpandData }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-6 pt-5">
      <StatusBadge status={job.status} />
      {job.taskStatus && (
        <StatusBadge tone={job.taskStatus === 'DONE' ? 'success' : 'warning'}>
          Task · {job.taskStatus === 'DONE' ? 'done' : 'to do'}
        </StatusBadge>
      )}
    </div>
  );
}

/** Read-only field grid — the blown-up job card body. */
function JobExpandFields({ job }: { job: JobExpandData }) {
  const photoUrls = job.photoUrls ?? [];
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-6 py-5 sm:grid-cols-3">
      <Field label="Company" value={job.company} />
      <Field label="Job PIC" value={job.jobPic} />
      <Field label="Customer Contact" value={job.contactNumber} mono />
      <Field label="Customer Name" value={job.username} />
      <Field label="Pick-up by" value={job.pickUpBy} />
      <Field label="Return by" value={job.retBy} />
      <Field label="Replacement" value={job.replacementVehicle} />
      <Field label="Replacement model" value={job.replacementVehicleModel} />
      <Field label="Repl. location" value={job.rplVehLocation} />
      <Field label="Send to workshop" value={job.sendToWorkshop} />
      <Field label="Job time" value={job.jobTime} mono />
      <div className="col-span-2 sm:col-span-3">
        <Field label="Job scope" value={job.jobScope} multiline />
      </div>
      {job.address && (
        <div className="col-span-2 sm:col-span-3">
          <Field label="Address" value={job.address} multiline />
        </div>
      )}
      {job.remarks && (
        <div className="col-span-2 sm:col-span-3">
          <Field label="Remarks" value={job.remarks} multiline />
        </div>
      )}
      {photoUrls.length > 0 && (
        <div className="col-span-2 sm:col-span-3">
          <p className="label-section text-[var(--color-gb-ink-soft)]">
            Attachment · {photoUrls.length}
          </p>
          <div className="mt-1">
            <AttachmentGrid urls={photoUrls} />
          </div>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  mono,
  multiline,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  multiline?: boolean;
}) {
  const display = value && String(value).trim() ? value : null;
  return (
    <div>
      <p className="label-section text-[var(--color-gb-ink-soft)]">{label}</p>
      <p
        className={`mt-1 text-sm text-charcoal ${mono ? 'tabular-nums' : ''} ${
          multiline ? 'whitespace-pre-wrap' : 'truncate'
        }`}
      >
        {display || <span className="text-neutral-300">-</span>}
      </p>
    </div>
  );
}
