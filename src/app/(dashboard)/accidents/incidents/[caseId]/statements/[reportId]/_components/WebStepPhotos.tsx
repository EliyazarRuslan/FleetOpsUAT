'use client';

import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { AreaField, YesNoField } from '@/app/m/(app)/accidents/_components/Fields';
import { patchSection, type StepProps } from '@/app/m/(app)/accidents/_components/stepProps';
import { fileHref } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import type { StatementAttachmentDto } from '@/lib/accidents/web/types';
import { useStatementFiles, type StatementFileKind } from '../_lib/useStatementFiles';

const SLOTS: ReadonlyArray<{ kind: StatementFileKind; label: string; pdf: boolean }> = [
  { kind: 'PHOTO', label: 'Damage photos', pdf: false },
  { kind: 'IC_DL', label: 'IC / driving licence', pdf: false },
  { kind: 'INSURANCE_CERT', label: 'Insurance certificate', pdf: true },
  { kind: 'POLICE_REPORT', label: 'Police report', pdf: true },
  { kind: 'COMPANY_STAMP', label: 'Company stamp', pdf: true },
  { kind: 'OTHER', label: 'Other documents', pdf: true },
];

interface WebStepPhotosProps extends StepProps {
  caseId: string;
  reportId: string;
  attachments: StatementAttachmentDto[];
}

interface ThumbProps {
  file: StatementAttachmentDto;
  href: string;
  disabled: boolean;
  onRemove: (file: StatementAttachmentDto) => void;
}

function Thumb({ file, href, disabled, onRemove }: ThumbProps) {
  const name = file.fileName ?? 'Attachment';
  return (
    <li className="flex flex-col gap-1">
      <a href={href} target="_blank" rel="noopener noreferrer" className="dashboard-touch interactive block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink" aria-label={`Open ${name}`}>
        {file.contentType?.startsWith('image/') ? (
          // eslint-disable-next-line @next/next/no-img-element -- access-checked file route; next/image cannot proxy it
          <img src={href} alt={name} loading="lazy" className="aspect-square w-full rounded-lg border border-[var(--color-warm-border)] object-cover" />
        ) : (
          <span className="flex aspect-square w-full items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] text-sm font-semibold text-ink">PDF</span>
        )}
      </a>
      {!disabled && (
        <button type="button" onClick={() => onRemove(file)} className="interactive touch-hit min-h-9 rounded-md text-xs font-semibold text-[var(--status-danger-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink" aria-label={`Remove ${name}`}>
          Remove
        </button>
      )}
    </li>
  );
}

interface SlotProps {
  slot: (typeof SLOTS)[number];
  files: StatementAttachmentDto[];
  hrefFor: (id: string) => string;
  disabled: boolean;
  busy: boolean;
  onAdd: (list: FileList | null) => void;
  onRemove: (file: StatementAttachmentDto) => void;
}

function Slot({ slot, files, hrefFor, disabled, busy, onAdd, onRemove }: SlotProps) {
  return (
    <section aria-label={slot.label} className="card flex flex-col gap-3 p-4">
      <h3 className="m-0 text-sm font-semibold text-ink">{slot.label}</h3>
      {files.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4">
          {files.map((f) => <Thumb key={f.id} file={f} href={hrefFor(f.id)} disabled={disabled} onRemove={onRemove} />)}
        </ul>
      )}
      {!disabled && (
        <label className="interactive flex min-h-11 w-fit cursor-pointer items-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-4 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-ink">
          {busy ? 'Adding…' : `Add ${slot.label.toLowerCase()}`}
          <input
            type="file"
            multiple={slot.kind === 'PHOTO'}
            accept={slot.pdf ? 'image/*,application/pdf' : 'image/*'}
            className="sr-only"
            disabled={busy}
            onChange={(ev) => { onAdd(ev.target.files); ev.target.value = ''; }}
          />
        </label>
      )}
    </section>
  );
}

/** Step 6 on the web — page-2 checklist files (uploaded straight away) and the yes/no checks. */
export default function WebStepPhotos({ form, set, disabled, caseId, reportId, attachments }: WebStepPhotosProps) {
  const files = useStatementFiles(caseId, reportId);
  const [removing, setRemoving] = useState<StatementAttachmentDto | null>(null);
  const c = form.checklist ?? {};
  const put = (patch: Partial<NonNullable<typeof form.checklist>>) => patchSection(form, set, 'checklist', patch);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {SLOTS.map((slot) => (
          <Slot
            key={slot.kind} slot={slot} files={attachments.filter((a) => a.kind === slot.kind)}
            hrefFor={(id) => fileHref.statementFile(caseId, reportId, id)} disabled={disabled}
            busy={files.busy !== null} onAdd={(list) => void files.add(slot.kind, list)} onRemove={setRemoving}
          />
        ))}
      </div>
      <p role="status" className="m-0 min-h-5 text-sm text-neutral-700">{files.message}</p>
      <YesNoField label="Photos provided / taken by workshop?" value={c.photosByWorkshop} onChange={(photosByWorkshop) => put({ photosByWorkshop })} disabled={disabled} />
      <YesNoField label="IC / DL photocopy done?" value={c.icDlCopy} onChange={(icDlCopy) => put({ icDlCopy })} disabled={disabled} />
      <YesNoField label="Company stamp needed?" value={c.companyStampNeeded} onChange={(companyStampNeeded) => put({ companyStampNeeded })} disabled={disabled} />
      <YesNoField label="Insurance cert provided?" value={c.insuranceCert} onChange={(insuranceCert) => put({ insuranceCert })} disabled={disabled} />
      <AreaField label="Other remarks" rows={3} value={c.remarks} onChange={(remarks) => put({ remarks })} disabled={disabled} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) void files.remove(removing.id);
          setRemoving(null);
        }}
        title="Remove this file?"
        description={`${removing?.fileName ?? 'The file'} is taken off the statement.`}
        confirmLabel="Remove"
        variant="danger"
        loading={files.busy === 'remove'}
      />
    </div>
  );
}
