'use client';

import { useId, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Input from '@/components/ui/Input';
import { DateField } from '@/components/ui/form/DateField';
import { toDateInput, toReadyIso } from './readyDate';
import type { JobField } from './jobRowActions';
import type { WorkshopJob } from './workshopJobs';

interface JobFieldDialogProps {
  job: WorkshopJob;
  field: JobField;
  onSave: (id: string, payload: Record<string, unknown>) => void;
  onClose: () => void;
}

const initialDraft = (job: WorkshopJob, field: JobField) =>
  (field === 'ready' ? toDateInput(job.estimatedReadyAt) : job.nextWorkshopJob ?? '');

function payloadFor(field: JobField, draft: string): Record<string, unknown> {
  if (field === 'ready') return { estimatedReadyAt: toReadyIso(draft) };
  return { nextWorkshopJob: draft.trim() || null };
}

/**
 * Edit est. ready date / next job from the row "⋮" menu — keeps both fields
 * editable when their table column is hidden because every row is empty.
 */
export default function JobFieldDialog({ job, field, onSave, onClose }: JobFieldDialogProps) {
  const [draft, setDraft] = useState(() => initialDraft(job, field));
  const formId = useId();
  const inputId = useId();
  const isReady = field === 'ready';
  const dirty = draft !== initialDraft(job, field);

  const submit = (e: React.FormEvent) => {
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
    e.preventDefault();
    if (dirty) onSave(job.id, payloadFor(field, draft));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      dirty={dirty}
      title={modalTitle(isReady ? 'Edit est. ready date' : 'Edit next job', job.vehicle.vehicleNumber)}
      footer={<ModalFooter primaryLabel="Save" form={formId} disabled={!dirty} />}
    >
      <form id={formId} onSubmit={submit}>
        {isReady ? (
          <DateField id={inputId} label="Est. ready date" value={draft} onChange={setDraft} hint="Leave empty to clear it." />
        ) : (
          <Input id={inputId} label="Next job" type="text" maxLength={255} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Tyre change at Ang Mo Kio" />
        )}
      </form>
    </Modal>
  );
}
