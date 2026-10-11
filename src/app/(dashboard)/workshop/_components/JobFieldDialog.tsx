'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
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
  const isReady = field === 'ready';
  const plate = job.vehicle.vehicleNumber;

  const submit = (e: React.FormEvent) => {
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
    e.preventDefault();
    if (draft !== initialDraft(job, field)) onSave(job.id, payloadFor(field, draft));
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="sm" title={`${isReady ? 'Est. ready date' : 'Next job'} — ${plate}`}>
      <form onSubmit={submit} className="space-y-4">
        {isReady ? (
          <Input label="Est. ready date" type="date" value={draft} onChange={(e) => setDraft(e.target.value)} />
        ) : (
          <Input label="Next job" type="text" maxLength={255} value={draft} onChange={(e) => setDraft(e.target.value)} />
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}
