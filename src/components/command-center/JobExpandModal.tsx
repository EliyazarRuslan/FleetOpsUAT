'use client';

import CaseAttachments from '@/components/ui/case/CaseAttachments';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { jobExpandFields, type JobExpandField } from './jobExpandFields';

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
  /** Opens the job's edit form (Edit job). */
  onEdit?: (jobId: string) => void;
}

/**
 * Board card detail: the job card blown up into a read-only field grid on the
 * standard Modal (Escape, backdrop or X closes). One status, empty fields
 * hidden; "Edit job" hands off to the edit form.
 */
export default function JobExpandModal({ job, onClose, onEdit }: Props) {
  const fields = jobExpandFields(job);
  const photoUrls = job.photoUrls ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={modalTitle('View job', job.vehicleNumber)}
      description={[job.timeSlotLabel, job.vehicleModel].filter(Boolean).join(' · ') || undefined}
      footer={
        onEdit && (
          <ModalFooter
            showCancel={false}
            primaryLabel="Edit job"
            onPrimary={() => {
              onEdit(job.id);
              onClose();
            }}
          />
        )
      }
    >
      <div className="space-y-5">
        <StatusBadge status={job.status} />
        {fields.length > 0 ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {fields.map((f) => <Field key={f.label} field={f} />)}
          </dl>
        ) : (
          <p className="text-sm text-neutral-500">No job details recorded yet.</p>
        )}
        {photoUrls.length > 0 && (
          <CaseAttachments urls={photoUrls} title="Attachments" label={`${job.vehicleNumber ?? 'Job'} attachments`} />
        )}
      </div>
    </Modal>
  );
}

function Field({ field }: { field: JobExpandField }) {
  return (
    <div className={field.wide ? 'col-span-2 sm:col-span-3' : undefined}>
      <dt className="label-section text-[var(--color-gb-ink-soft)]">{field.label}</dt>
      <dd
        className={`mt-1 text-sm text-charcoal ${field.mono ? 'tabular-nums' : ''} ${field.wide ? 'whitespace-pre-wrap' : 'truncate'}`}
        title={field.wide ? undefined : field.value}
      >
        {field.value}
      </dd>
    </div>
  );
}
