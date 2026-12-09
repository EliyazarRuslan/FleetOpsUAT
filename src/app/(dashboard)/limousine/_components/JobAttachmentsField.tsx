'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { MASTER_RATE_DOCUMENT_ACCEPT, type AccountMasterRateDocument } from '@/lib/limousineAccountRates';
import { masterRateDocumentError } from './MasterRateDocuments';

interface DocumentListResponse { success: boolean; data: AccountMasterRateDocument[] }

const documentsUrl = (jobId: string) => `/api/bookings/${encodeURIComponent(jobId)}/documents`;
export const jobDocumentsKey = (jobId: string) => ['limousine-job-documents', jobId] as const;

/** Upload one file to a saved job. */
export async function uploadJobDocument(jobId: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  const response = await fetch(documentsUrl(jobId), { method: 'POST', body });
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? `Could not upload ${file.name}`);
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const chipClass = 'flex items-center justify-between gap-2 rounded-md border border-[var(--color-warm-border)] px-2 py-1 text-xs';

/**
 * New Job → Attachments (under PO/Client Ref).
 * - New job (`jobId` null): files are held in `pending` and uploaded by Create job.
 * - Edit Details (`jobId` set): files upload straight to the job; saved files
 *   are listed and can be removed.
 */
export default function JobAttachmentsField({ jobId, pending, onPendingChange }: {
  jobId: string | null;
  pending: File[];
  onPendingChange: (files: File[]) => void;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AccountMasterRateDocument | null>(null);

  const saved = useQuery<DocumentListResponse>({
    queryKey: jobDocumentsKey(jobId ?? ''),
    enabled: Boolean(jobId),
    queryFn: async () => {
      const response = await fetch(documentsUrl(jobId!));
      const result = await response.json().catch(() => ({})) as DocumentListResponse & { error?: string };
      if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Could not load attachments');
      return result;
    },
  });

  const upload = useMutation({
    mutationFn: async (files: File[]) => { for (const file of files) await uploadJobDocument(jobId!, file); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobDocumentsKey(jobId ?? '') }),
  });

  const remove = useMutation({
    mutationFn: async (document: AccountMasterRateDocument) => {
      const response = await fetch(`${documentsUrl(jobId!)}?documentId=${encodeURIComponent(document.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Could not remove attachment');
    },
    onSuccess: () => setRemoving(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobDocumentsKey(jobId ?? '') }),
  });

  function onPick(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (inputRef.current) inputRef.current.value = '';
    if (!files.length) return;
    const problems = files.map(masterRateDocumentError).filter(Boolean);
    setPickError(problems.length ? problems.join(' ') : null);
    const valid = files.filter((file) => !masterRateDocumentError(file));
    if (!valid.length) return;
    if (jobId) upload.mutate(valid);
    else onPendingChange([...pending, ...valid]);
  }

  const rows = jobId ? saved.data?.data ?? [] : [];
  const error = pickError ?? upload.error?.message ?? remove.error?.message ?? (saved.isError ? saved.error.message : null);

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span id="lj-job-attachments-label" className="label-th">Attachments</span>
        <input ref={inputRef} type="file" multiple accept={MASTER_RATE_DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1}
          aria-hidden="true" onChange={(event) => onPick(event.target.files)} />
        <button type="button" aria-describedby="lj-job-attachments-label" disabled={upload.isPending} onClick={() => inputRef.current?.click()}
          className="interactive rounded-lg border border-[var(--color-primary)] px-3 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50">
          {upload.isPending ? 'Uploading...' : 'Attach file'}
        </button>
      </div>
      {saved.isLoading && jobId && <p className="text-xs text-neutral-500">Loading attachments...</p>}
      {(rows.length > 0 || pending.length > 0) && (
        <ul aria-labelledby="lj-job-attachments-label" className="grid gap-1">
          {rows.map((document) => (
            <li key={document.id} className={chipClass}>
              <a href={document.url} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate font-medium text-[var(--color-primary)] underline-offset-2 hover:underline focus-visible:underline">
                {document.originalName}
              </a>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tabular-nums text-neutral-500">{formatSize(document.sizeBytes)}</span>
                <button type="button" aria-label={`Remove ${document.originalName}`} onClick={() => setRemoving(document)} className="interactive rounded-md px-1">Remove</button>
              </span>
            </li>
          ))}
          {pending.map((file, index) => (
            <li key={`${file.name}-${index}`} className={chipClass}>
              <span className="min-w-0 truncate">{file.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tabular-nums text-neutral-500">{formatSize(file.size)} · uploads on Create job</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onPendingChange(pending.filter((_, i) => i !== index))} className="interactive rounded-md px-1">Remove</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)}
        loading={remove.isPending} variant="danger" title={`Remove ${removing?.originalName ?? 'attachment'}?`}
        description="The file is detached from this job." confirmLabel="Remove" />
    </div>
  );
}
