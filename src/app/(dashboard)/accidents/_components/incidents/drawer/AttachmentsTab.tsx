'use client';

import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { incidentApi } from '../../../_lib/incidentApi';
import AttachmentSlotCard from './AttachmentSlotCard';
import { attachmentSlots, uploadForm, type SlotFile } from './attachmentModel';
import type { IncidentTabProps } from './tabTypes';
import { useTabWrite } from './useTabWrite';

/** Attachments tab: the SAS checklist slots with case-level and statement files. */
export default function AttachmentsTab({ detail, caseId, canDo, refresh }: IncidentTabProps) {
  const canEdit = canDo('edit-case');
  const write = useTabWrite(refresh);
  const [removing, setRemoving] = useState<SlotFile | null>(null);
  const slots = attachmentSlots(caseId, detail.attachments, canDo('reveal-nric'));

  const actions = canEdit ? {
    busyKey: write.busy,
    upload: (kind: SlotFile['attachment']['kind']) => (file: File) => {
      void write.run(`upload:${kind}`, () => incidentApi.uploadCaseFile(caseId, uploadForm(kind, file)));
    },
    addLink: (url: string) => write.run('link', () => incidentApi.addVideoLink(caseId, url)),
    remove: (file: SlotFile) => { write.clearError(); setRemoving(file); },
  } : null;

  const confirmRemove = async () => {
    if (!removing) return;
    const id = removing.attachment.id;
    if (await write.run(`remove:${id}`, () => incidentApi.removeCaseFile(caseId, id))) setRemoving(null);
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-neutral-500">
        {canEdit
          ? 'Photos for damage; a photo or PDF for documents. Files from a statement can only be changed on that statement.'
          : 'Your role can view attachments but not add or remove them.'}
      </p>
      {write.error && !removing && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      {slots.map((slot) => (
        <AttachmentSlotCard key={slot.kind} slot={slot} actions={actions && { ...actions, upload: actions.upload(slot.kind) }} />
      ))}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        title="Remove this file?"
        description={removing ? `${removing.view.name} will be removed from the case. The removal is recorded in the case history.` : undefined}
        confirmLabel="Remove file"
        variant="danger"
        loading={removing !== null && write.busy === `remove:${removing.attachment.id}`}
      >
        {write.error && removing && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      </ConfirmDialog>
    </div>
  );
}
