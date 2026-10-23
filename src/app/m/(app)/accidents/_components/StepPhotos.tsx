'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import { normalizeConditionPhoto } from '@/lib/mobile/image';
import { attachmentPath } from '@/lib/accidents/mobile/files';
import { statementPath, uploadStatementFile, type QueueFacts, type UploadKind } from '@/lib/accidents/mobile/sync';
import type { MobileAttachmentDto } from '@/server/accidents/mobile/dto';
import AuthedImage from './AuthedImage';
import { AreaField, YesNoField } from './Fields';
import { patchSection, type StepProps } from './stepProps';

const SLOTS: ReadonlyArray<{ kind: UploadKind; label: string; hint: string; pdf: boolean }> = [
  { kind: 'PHOTO', label: 'Damage photos', hint: 'Stamped with time, place and plate. Saved on the phone if you are offline.', pdf: false },
  { kind: 'IC_DL', label: 'IC / driving licence', hint: 'Needs a connection — not kept on the phone.', pdf: false },
  { kind: 'INSURANCE_CERT', label: 'Insurance certificate', hint: 'Needs a connection.', pdf: true },
  { kind: 'POLICE_REPORT', label: 'Police report', hint: 'Needs a connection.', pdf: true },
  { kind: 'COMPANY_STAMP', label: 'Company stamp', hint: 'Needs a connection.', pdf: true },
  { kind: 'OTHER', label: 'Other documents', hint: 'Needs a connection.', pdf: true },
];

interface StepPhotosProps extends StepProps {
  statementRef: string;
  attachments: MobileAttachmentDto[];
  facts: QueueFacts;
  /** Damage photos waiting in this phone's queue. */
  queuedPhotos: number;
}

function SlotFiles({ files, statementRef, onRemove, disabled }: { files: MobileAttachmentDto[]; statementRef: string; onRemove: (id: string) => void; disabled: boolean }) {
  if (files.length === 0) return null;
  return (
    <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
      {files.map((f) => (
        <li key={f.id} className="flex flex-col gap-1">
          <AuthedImage path={attachmentPath(statementRef, f.id)} alt={f.fileName ?? 'Attachment'} className="aspect-square w-full rounded-lg object-cover" />
          {!disabled && (
            <button type="button" onClick={() => onRemove(f.id)} className="interactive min-h-11 rounded-lg text-mobile-label font-semibold text-[var(--color-danger)]">
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function useUploads(statementRef: string, facts: QueueFacts) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<UploadKind | null>(null);
  const [message, setMessage] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['mobile-accident', statementRef] });
  async function add(kind: UploadKind, list: FileList | null) {
    if (!list?.length) return;
    setBusy(kind);
    setMessage('');
    try {
      const outcomes = await Promise.all(Array.from(list).map(async (raw) => {
        const file = raw.type === 'application/pdf' ? raw : await normalizeConditionPhoto(raw);
        return uploadStatementFile(statementRef, kind, file, raw.name || 'photo.jpg', facts);
      }));
      const queued = outcomes.filter((o) => o === 'queued').length;
      setMessage(queued ? `${queued} saved on this phone — they send when you are back online.` : 'Added.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add the file.');
    } finally {
      setBusy(null);
    }
  }
  async function remove(id: string) {
    try {
      await mobileApi.del(`${statementPath(statementRef)}/files/${encodeURIComponent(id)}`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not remove the file.');
    }
  }
  return { busy, message, add, remove };
}

/** Step 6 — the page-2 checklist: damage photos and documents. */
export default function StepPhotos({ form, set, disabled, statementRef, attachments, facts, queuedPhotos }: StepPhotosProps) {
  const uploads = useUploads(statementRef, facts);
  const c = form.checklist ?? {};
  const put = (patch: Partial<NonNullable<typeof form.checklist>>) => patchSection(form, set, 'checklist', patch);
  return (
    <div className="flex flex-col gap-4">
      {SLOTS.map((slot) => (
        <section key={slot.kind} aria-label={slot.label} className="card flex flex-col gap-2 p-4">
          <h3 className="m-0 text-mobile-body font-semibold text-charcoal">{slot.label}</h3>
          <p className="m-0 text-mobile-support text-neutral-600">{slot.kind === 'PHOTO' && queuedPhotos ? `${queuedPhotos} waiting to send. ` : ''}{slot.hint}</p>
          <SlotFiles files={attachments.filter((a) => a.kind === slot.kind)} statementRef={statementRef} onRemove={(id) => void uploads.remove(id)} disabled={disabled} />
          <label className="interactive flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white px-4 text-mobile-support font-semibold text-charcoal">
            {uploads.busy === slot.kind ? 'Adding…' : `Add ${slot.label.toLowerCase()}`}
            <input
              type="file"
              multiple={slot.kind === 'PHOTO'}
              accept={slot.pdf ? 'image/*,application/pdf' : 'image/*'}
              capture={slot.kind === 'PHOTO' ? 'environment' : undefined}
              className="sr-only"
              disabled={disabled || uploads.busy !== null}
              onChange={(e) => void uploads.add(slot.kind, e.target.files)}
            />
          </label>
        </section>
      ))}
      <p role="status" className="m-0 min-h-5 text-mobile-support text-neutral-700">{uploads.message}</p>
      <YesNoField label="Photos provided / taken by workshop?" value={c.photosByWorkshop} onChange={(photosByWorkshop) => put({ photosByWorkshop })} disabled={disabled} />
      <YesNoField label="IC / DL photocopy done?" value={c.icDlCopy} onChange={(icDlCopy) => put({ icDlCopy })} disabled={disabled} />
      <YesNoField label="Company stamp needed?" value={c.companyStampNeeded} onChange={(companyStampNeeded) => put({ companyStampNeeded })} disabled={disabled} />
      <YesNoField label="Insurance cert provided?" value={c.insuranceCert} onChange={(insuranceCert) => put({ insuranceCert })} disabled={disabled} />
      <AreaField label="Other remarks" rows={3} value={c.remarks} onChange={(remarks) => put({ remarks })} disabled={disabled} />
    </div>
  );
}
