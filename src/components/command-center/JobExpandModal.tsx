'use client';

import CaseAttachments from '@/components/ui/case/CaseAttachments';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { jobExpandFields } from './jobExpandFields';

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
          // Shared record fields in production's modal grid and label style;
          // values wrap instead of truncating; empty fields stay hidden.
          <RecordFieldGrid cols="dense-3" className="gap-x-6 gap-y-4">
            {fields.map((f) => (
              <RecordField
                key={f.label}
                label={f.label}
                value={f.value}
                kind={f.wide ? 'multiline' : 'text'}
                span={f.wide ? 'full' : 1}
                density="dialog"
                labelClass="label-section text-[var(--color-gb-ink-soft)]"
                className={f.mono ? '[&_dd]:tabular-nums' : undefined}
              />
            ))}
          </RecordFieldGrid>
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
